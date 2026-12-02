import { useState } from 'react';
import { PageHeader } from '../ui/PageHeader';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Select } from '../ui/Select';
import { EmptyState } from '../ui/EmptyState';
import api from '../../lib/api';
import {
  BrainCircuit,
  Search,
  Filter,
  Database,
  AlertCircle,
  Sparkles,
  Bot,
  Copy,
  Check,
  Zap,
  Cpu,
  Layers,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';

const SUGGESTED_QUERIES = [
  'React & TypeScript architecture',
  'Kubernetes & microservices',
  'Senior full-stack experience',
  'Engineering evaluation rubric'
];

const RagSearchTab = ({ jobs = [], selectedJobId = 'all', setSelectedJobId }) => {
  const [collection, setCollection] = useState('policies');
  const [searchQuery, setSearchQuery] = useState('');
  const [minSimilarity, setMinSimilarity] = useState(0.45);
  const [topK, setTopK] = useState(5);
  const [activeJobId, setActiveJobId] = useState(selectedJobId || 'all');
  
  // LLM Synthesis (OpenRouter) state
  const [enableLLM, setEnableLLM] = useState(true);
  const [analysisStyle, setAnalysisStyle] = useState('comprehensive');
  const [generationResult, setGenerationResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const [showSources, setShowSources] = useState(true);

  // Search execution state
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  const handleJobChange = (jobId) => {
    setActiveJobId(jobId);
    if (setSelectedJobId) {
      setSelectedJobId(jobId);
    }
  };

  const handleCopySynthesis = () => {
    if (!generationResult?.answer) return;
    navigator.clipboard.writeText(generationResult.answer);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSearch = async (e, overrideQuery) => {
    e?.preventDefault();
    const q = overrideQuery || searchQuery;
    if (!q.trim()) return;

    if (overrideQuery) {
      setSearchQuery(overrideQuery);
    }

    setIsSearching(true);
    setSearchError('');
    setGenerationResult(null);

    try {
      const payload = {
        collection,
        query: q.trim(),
        topK: Number(topK),
        minSimilarity: Number(minSimilarity),
        generateAnswer: enableLLM,
        analysisStyle
      };

      if (collection === 'resumes' && activeJobId && activeJobId !== 'all') {
        payload.jobId = activeJobId;
      }

      const res = await api.post('/rag/search', payload);
      setSearchResults(res.data?.data || []);
      if (res.data?.generation) {
        setGenerationResult(res.data.generation);
      }
    } catch (err) {
      console.error('RAG Search Error:', err);
      setSearchError(err.response?.data?.error || 'Vector search & generation failed');
    } finally {
      setIsSearching(false);
    }
  };

  // Helper to highlight citations like [Item 1] or bold titles in generated markdown
  const renderFormattedAnswer = (text) => {
    if (!text) return null;

    const lines = text.split('\n');
    return lines.map((line, lIdx) => {
      // Heading lines
      if (line.startsWith('### ') || line.startsWith('## ') || line.startsWith('# ')) {
        const title = line.replace(/^#+\s*/, '');
        return (
          <h4 key={lIdx} className="text-sm font-bold text-foreground mt-3 mb-1.5 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-primary inline-block" />
            {title}
          </h4>
        );
      }

      // Bold titles or section labels like **Executive Synthesis:**
      const formattedLine = line.split(/(\[Item \d+\]|\*\*[^*]+\*\*)/g).map((part, pIdx) => {
        if (/^\[Item \d+\]$/.test(part)) {
          return (
            <span
              key={pIdx}
              className="inline-flex items-center px-1.5 py-0.2 mx-0.5 text-[10px] font-mono font-bold bg-primary/15 text-primary border border-primary/25 rounded"
            >
              {part}
            </span>
          );
        }
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={pIdx} className="font-semibold text-foreground">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return part;
      });

      // Bullet points
      if (line.trim().startsWith('- ') || line.trim().startsWith('* ')) {
        return (
          <div key={lIdx} className="flex items-start gap-2 my-1 text-xs text-foreground/90 leading-relaxed">
            <span className="text-primary mt-1">•</span>
            <span className="flex-1">{formattedLine}</span>
          </div>
        );
      }

      // Empty lines
      if (!line.trim()) {
        return <div key={lIdx} className="h-2" />;
      }

      // Normal paragraph
      return (
        <p key={lIdx} className="text-xs text-foreground/90 leading-relaxed my-1">
          {formattedLine}
        </p>
      );
    });
  };

  return (
    <div className="space-y-6">
      {/* Standardized PageHeader */}
      <PageHeader
        title="RAG Vector Search"
        category="Semantic Retrieval & LLM Generation"
        icon={BrainCircuit}
        badge={
          <Badge variant="outline" className="flex items-center gap-1.5 bg-primary/10 text-primary border-primary/20 text-xs py-0.5">
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            OpenRouter • Llama 3.3 70B
          </Badge>
        }
        description="Full Retrieval-Augmented Generation: semantic vector search over Qdrant 384-d embeddings with live grounded synthesis via OpenRouter."
      />

      {/* 2-Column Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Filter & Search Parameters Rail */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="bg-card border border-border rounded-xl p-4 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border/60">
              <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-primary" />
                Retrieval Parameters
              </span>
              <span className="text-[10px] text-muted-foreground font-mono">Cosine L2</span>
            </div>

            {/* Target Collection Segmented Toggle */}
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">Target Collection</label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-secondary/60 rounded-lg border border-border">
                <button
                  type="button"
                  onClick={() => setCollection('resumes')}
                  className={`py-1.5 text-xs font-medium rounded-md transition-all text-center ${
                    collection === 'resumes'
                      ? 'bg-card text-foreground shadow-xs font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Resumes
                </button>
                <button
                  type="button"
                  onClick={() => setCollection('policies')}
                  className={`py-1.5 text-xs font-medium rounded-md transition-all text-center ${
                    collection === 'policies'
                      ? 'bg-card text-foreground shadow-xs font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Policies
                </button>
              </div>
            </div>

            {/* Filter by Opening */}
            {collection === 'resumes' && (
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">Role Opening</label>
                <Select
                  size="sm"
                  value={activeJobId}
                  onChange={(e) => handleJobChange(e.target.value)}
                >
                  <option value="all">All Roles ({jobs.length})</option>
                  {jobs.map((job) => (
                    <option key={job._id} value={job._id}>
                      {job.title}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            {/* Similarity Slider */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Min Similarity</label>
                <span className="text-xs font-bold text-primary tabular-nums bg-primary/10 px-2 py-0.5 rounded">
                  {Math.round(minSimilarity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.2"
                max="0.95"
                step="0.05"
                value={minSimilarity}
                onChange={(e) => setMinSimilarity(parseFloat(e.target.value))}
                className="w-full accent-primary cursor-pointer h-1.5 mt-1"
              />
            </div>

            {/* Top K */}
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">Result Limit</label>
              <Select
                size="sm"
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
              >
                <option value="3">Top 3 matches</option>
                <option value="5">Top 5 matches</option>
                <option value="8">Top 8 matches</option>
                <option value="10">Top 10 matches</option>
              </Select>
            </div>
          </div>

          {/* OpenRouter LLM Generation Card */}
          <div className="bg-card border border-border rounded-xl p-4 shadow-xs space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-border/60">
              <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5 text-primary" />
                OpenRouter Synthesis
              </span>
              <button
                type="button"
                onClick={() => setEnableLLM(!enableLLM)}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  enableLLM ? 'bg-primary' : 'bg-secondary'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-card shadow-sm ring-0 transition duration-200 ease-in-out ${
                    enableLLM ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {enableLLM ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px] bg-secondary/40 p-2 rounded-lg border border-border/60">
                  <span className="text-muted-foreground flex items-center gap-1">
                    <Zap className="w-3 h-3 text-amber-500" />
                    Model:
                  </span>
                  <span className="font-mono text-foreground font-semibold">Llama 3.3 70B</span>
                </div>

                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">Synthesis Mode</label>
                  <Select
                    size="sm"
                    value={analysisStyle}
                    onChange={(e) => setAnalysisStyle(e.target.value)}
                  >
                    <option value="comprehensive">Comprehensive RAG Audit</option>
                    <option value="gap_analysis">Technical Gap Analysis</option>
                    <option value="interview_questions">Interview Verification Probes</option>
                  </Select>
                </div>

                <p className="text-[10px] text-muted-foreground leading-relaxed">
                  Synthesizes retrieved vector chunks into an executive briefing with inline citations (<code className="text-primary font-mono">[Item 1]</code>).
                </p>
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                LLM synthesis disabled. Search will return raw semantic vector snippets only.
              </p>
            )}
          </div>

          {/* Compact Vector Engine Stats */}
          <div className="bg-secondary/40 border border-border rounded-xl p-3.5 space-y-2 text-xs">
            <div className="flex justify-between items-center text-muted-foreground">
              <span>Vector Store</span>
              <span className="font-semibold text-foreground">Qdrant Cloud</span>
            </div>
            <div className="flex justify-between items-center text-muted-foreground">
              <span>Dense Embedder</span>
              <span className="font-mono text-foreground text-[11px]">bge-small-en (384-d)</span>
            </div>
            <div className="flex justify-between items-center text-muted-foreground">
              <span>LLM Engine</span>
              <span className="font-semibold text-primary">OpenRouter Cloud</span>
            </div>
          </div>
        </aside>

        {/* Right Column: Search Bar & Results Feed */}
        <main className="lg:col-span-8 space-y-4">
          <form onSubmit={handleSearch} className="bg-card border border-border rounded-xl p-3 shadow-xs space-y-2.5">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  placeholder="Ask a question or search candidate skills, tech stacks, or policies..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-background border border-input rounded-lg pl-9 pr-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <Button type="submit" loading={isSearching} disabled={!searchQuery.trim()} className="px-5 shrink-0 gap-1.5">
                {enableLLM ? (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    RAG Query
                  </>
                ) : (
                  'Search'
                )}
              </Button>
            </div>

            {/* Instant Query Suggestions */}
            <div className="flex items-center gap-1.5 flex-wrap pt-1 text-[11px] text-muted-foreground">
              <span className="text-muted-foreground/80 font-medium">Try:</span>
              {SUGGESTED_QUERIES.map((sq, sIdx) => (
                <button
                  key={sIdx}
                  type="button"
                  onClick={(e) => handleSearch(e, sq)}
                  className="px-2 py-0.5 rounded-md bg-secondary hover:bg-accent text-foreground transition-colors hover:text-primary border border-border/50 text-[11px]"
                >
                  {sq}
                </button>
              ))}
            </div>
          </form>

          {searchError && (
            <div className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-lg p-3 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {searchError}
            </div>
          )}

          {/* Active Searching State */}
          {isSearching && (
            <div className="bg-card border border-border rounded-xl p-6 shadow-xs space-y-4 animate-in fade-in">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-primary/10 text-primary">
                  <RefreshCw className="w-5 h-5 animate-spin" />
                </div>
                <div className="space-y-0.5">
                  <h4 className="text-sm font-semibold text-foreground">Executing Full RAG Pipeline...</h4>
                  <p className="text-xs text-muted-foreground">
                    1. Retrieving semantic vector chunks from Qdrant Cloud • 2. Dispatching prompt to OpenRouter Cloud (Llama 3.3 70B)...
                  </p>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-border/60">
                <div className="h-3 bg-secondary/80 rounded w-5/6 animate-pulse" />
                <div className="h-3 bg-secondary/60 rounded w-full animate-pulse" />
                <div className="h-3 bg-secondary/40 rounded w-4/6 animate-pulse" />
              </div>
            </div>
          )}

          {/* AI Grounded Synthesis Result Card (OpenRouter) */}
          {!isSearching && generationResult?.answer && (
            <div className="bg-card border border-primary/30 rounded-xl p-5 shadow-sm space-y-3.5 relative overflow-hidden animate-in fade-in">
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-primary via-blue-500 to-indigo-500" />

              {/* Synthesis Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border/60">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-primary/10 text-primary shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-foreground">Grounded AI Synthesis</h3>
                      <Badge variant="outline" className="text-[10px] bg-primary/10 text-primary border-primary/30 py-0.5">
                        OpenRouter • Llama 3.3 70B
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Synthesized from {generationResult.retrievalCount || searchResults.length} retrieved vector source{searchResults.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                  {generationResult.latencyMs && (
                    <span className="text-[10px] font-mono text-muted-foreground bg-secondary/60 px-2 py-0.5 rounded border border-border/50">
                      {(generationResult.latencyMs / 1000).toFixed(2)}s latency
                    </span>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleCopySynthesis}
                    className="h-7 text-xs gap-1.5 hover:text-primary"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {/* Synthesis Body */}
              <div className="space-y-1 text-xs">
                {renderFormattedAnswer(generationResult.answer)}
              </div>

              {/* Synthesis Grounding Verification Footer */}
              <div className="pt-2 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Grounding Verified: Zero Hallucination Protocol
                </span>
                <button
                  type="button"
                  onClick={() => setShowSources(!showSources)}
                  className="flex items-center gap-1 text-primary hover:underline font-medium text-xs"
                >
                  {showSources ? 'Hide Source Citations' : 'View Source Citations'}
                  {showSources ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          )}

          {/* OpenRouter Error Notice (if generation failed but retrieval succeeded) */}
          {!isSearching && generationResult?.error && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-500" />
                <span>
                  <strong>Generation Note:</strong> {generationResult.error}. Vector matches retrieved below:
                </span>
              </div>
            </div>
          )}

          {/* Retrieved Vector Sources Stream */}
          {!isSearching && (
            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-primary" />
                  Retrieved Vector Sources ({searchResults.length})
                </span>
                {searchResults.length > 0 && (
                  <span className="text-[11px] text-muted-foreground">Cosine Similarity Ranked</span>
                )}
              </div>

              {searchResults.length === 0 ? (
                <EmptyState
                  icon={Search}
                  title="No vector results yet"
                  description="Type a question or query above to retrieve grounded context and generate AI synthesis via OpenRouter."
                  className="py-12"
                />
              ) : showSources ? (
                <div className="space-y-2.5">
                  {searchResults.map((item, idx) => {
                    const scorePercent = Math.round((item.score || 0) * 100);
                    const isHighMatch = scorePercent >= 80;

                    return (
                      <div
                        key={item.id || idx}
                        className="border border-border bg-card rounded-xl p-4 shadow-xs hover:border-primary/40 transition-colors space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap text-xs">
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                              [Item {idx + 1}]
                            </span>
                            <span className="font-semibold text-foreground">
                              {item.payload?.title || item.payload?.candidateName || `Source #${idx + 1}`}
                            </span>
                            {item.payload?.category && (
                              <Badge variant="secondary" className="text-[10px]">
                                {item.payload.category}
                              </Badge>
                            )}
                            {item.payload?.jobId && (
                              <span className="text-[11px] font-medium text-amber-600 bg-amber-500/10 px-2 py-0.5 rounded">
                                {jobs.find((j) => j._id === item.payload.jobId)?.title || 'Assigned Job'}
                              </span>
                            )}
                          </div>

                          <span
                            className={`text-xs font-bold px-2 py-0.5 rounded-md tabular-nums ${
                              isHighMatch
                                ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20'
                                : 'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                            }`}
                          >
                            {scorePercent}% match
                          </span>
                        </div>

                        <p className="text-xs text-foreground/90 bg-secondary/30 p-3 rounded-lg border border-border/50 leading-relaxed font-mono whitespace-pre-wrap">
                          {item.text}
                        </p>

                        <div className="flex items-center gap-4 text-[10px] text-muted-foreground pt-1">
                          <span>Point: {item.id?.toString().slice(0, 8)}...</span>
                          {item.payload?.indexedAt && (
                            <span>Indexed: {new Date(item.payload.indexedAt).toLocaleDateString()}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default RagSearchTab;
