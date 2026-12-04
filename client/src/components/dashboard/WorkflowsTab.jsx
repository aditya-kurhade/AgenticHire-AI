import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import api from '../../lib/api';
import { PageHeader } from '../ui/PageHeader';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { Button } from '../ui/Button';
import { GitHubScoreTooltip } from './GitHubScoreTooltip';
import { LeetCodeScoreTooltip } from './LeetCodeScoreTooltip';
import { LeetCodeIcon } from '../ui/LeetCodeIcon';
import { InterviewModal } from './InterviewModal';
import {
  GitFork,
  Code2,
  Database,
  FileText,
  GitCompare,
  CheckSquare,
  UserCheck,
  MessageSquare,
  Mail,
  RotateCw,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Play,
  Terminal,
  Clock,
  FastForward,
  Slash,
  Eye,
  FileQuestion,
  Zap
} from 'lucide-react';

const STEP_ICONS = {
  resume_parser: FileText,
  embedding_agent: Database,
  matching_agent: GitCompare,
  github_mcp: Code2,
  shortlisting_agent: CheckSquare,
  human_approval: UserCheck,
  interview_agent: MessageSquare,
  email_agent: Mail
};

export default function WorkflowsTab({
  candidates,
  selectedCandidateId,
  setSelectedCandidateId,
  selectedWorkflow,
  workflowLogs = [],
  workflowActionLoading,
  handleApproveWorkflow,
  handleRetryWorkflow,
  llmSettings,
  nodeColorsSpec
}) {
  const selectedCandidate = candidates?.find(c => c.id === selectedCandidateId);
  const [isInterviewModalOpen, setIsInterviewModalOpen] = useState(false);
  const [autoApproval, setAutoApproval] = useState({ enabled: false, threshold: 80 });
  const [autoApprovalUpdating, setAutoApprovalUpdating] = useState(false);
  const [isRetriggering, setIsRetriggering] = useState(false);

  const handleRetriggerCurrent = async () => {
    if (!selectedCandidateId) return;
    setIsRetriggering(true);
    try {
      await api.post('/candidates/batch-retrigger', {
        candidateIds: [selectedCandidateId]
      });
      toast.success('Pipeline re-triggered from Step 1!');
    } catch (err) {
      console.error('Failed to re-trigger workflow:', err);
      toast.error(err.response?.data?.error || 'Failed to re-trigger workflow');
    } finally {
      setIsRetriggering(false);
    }
  };

  useEffect(() => {
    // Fetch initial workflow automation settings
    api.get('/workflow/settings')
      .then(res => {
        const auto = res.data?.data?.automation;
        if (auto) {
          setAutoApproval({
            enabled: !!auto.autoApprovalEnabled,
            threshold: auto.autoApprovalThreshold || 80
          });
        }
      })
      .catch(err => console.error('Failed to load automation settings:', err));
  }, []);

  const handleToggleAutoApproval = async () => {
    const nextEnabled = !autoApproval.enabled;
    setAutoApprovalUpdating(true);
    try {
      await api.post('/workflow/automation-settings', {
        autoApprovalEnabled: nextEnabled,
        autoApprovalThreshold: autoApproval.threshold
      });
      setAutoApproval(prev => ({ ...prev, enabled: nextEnabled }));
      toast.success(
        nextEnabled
          ? `Auto-approval enabled (Scores >= ${autoApproval.threshold}% bypass pause)`
          : 'Auto-approval disabled (All candidates pause at Human Review)'
      );
    } catch (err) {
      console.error('Failed to toggle auto approval:', err);
      toast.error('Failed to update auto approval settings');
    } finally {
      setAutoApprovalUpdating(false);
    }
  };

  const handleUpdateThreshold = async (newVal) => {
    const val = Number(newVal);
    setAutoApproval(prev => ({ ...prev, threshold: val }));
    try {
      await api.post('/workflow/automation-settings', {
        autoApprovalEnabled: autoApproval.enabled,
        autoApprovalThreshold: val
      });
    } catch (err) {
      console.error('Failed to update threshold:', err);
    }
  };

  const statusLabel = selectedWorkflow
    ? selectedWorkflow.status.replace(/_/g, ' ')
    : 'No workflow';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Orchestration Engine"
        category="Autonomous Agents"
        icon={GitFork}
        description="Monitor pipeline execution, checkpoints, and human review points."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Auto-Approval Rule Control Pill */}
            <div className={`px-2.5 py-1 rounded-lg border transition-all flex items-center gap-2.5 shadow-2xs ${
              autoApproval.enabled
                ? 'bg-primary/5 border-primary/30 text-foreground'
                : 'bg-card border-border text-muted-foreground'
            }`}>
              <div className="flex items-center gap-1.5">
                <div className={`w-5 h-5 rounded-md flex items-center justify-center ${
                  autoApproval.enabled ? 'bg-amber-500/15 text-amber-500' : 'bg-muted text-muted-foreground'
                }`}>
                  <Zap className={`w-3 h-3 ${autoApproval.enabled ? 'fill-amber-500' : ''}`} />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block leading-tight">
                    Auto-Approve
                  </span>
                  <span className="text-xs font-semibold text-foreground">
                    {autoApproval.enabled ? `≥${autoApproval.threshold}% Match` : 'Manual'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={autoApproval.enabled}
                disabled={autoApprovalUpdating}
                onClick={handleToggleAutoApproval}
                aria-label="Toggle auto approval"
                className={`w-8 h-4.5 rounded-full p-0.5 transition-colors relative cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary ${
                  autoApproval.enabled ? 'bg-primary' : 'bg-muted-foreground/30'
                }`}
              >
                <div
                  className={`w-3.5 h-3.5 rounded-full bg-white transition-transform shadow-xs ${
                    autoApproval.enabled ? 'translate-x-3.5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="bg-card border border-border px-3 py-1.5 rounded-lg shadow-xs">
              <span className="text-[10px] uppercase font-semibold text-muted-foreground block leading-tight">Workflow Status</span>
              <div className="flex items-center gap-1.5 mt-0.5">
                <div className={`w-2 h-2 rounded-full ${
                  selectedWorkflow?.status === 'running' ? 'bg-blue-500 animate-pulse' :
                  selectedWorkflow?.status === 'paused_approval' ? 'bg-amber-500 animate-pulse' :
                  selectedWorkflow?.status === 'success' ? 'bg-emerald-500' :
                  selectedWorkflow?.status === 'failed' ? 'bg-destructive' : 'bg-muted-foreground/40'
                }`} />
                <span className="text-xs font-semibold text-foreground uppercase">{statusLabel}</span>
              </div>
            </div>
            <div className="bg-card border border-border px-3 py-1.5 rounded-lg shadow-xs hidden sm:block">
              <span className="text-[10px] uppercase font-semibold text-muted-foreground block leading-tight">Checkpointer</span>
              <span className="text-primary text-xs font-semibold flex items-center gap-1 mt-0.5">
                <Database className="w-3.5 h-3.5" /> PostgreSQL
              </span>
            </div>
          </div>
        }
      />

      {candidates.length === 0 ? (
        <EmptyState
          icon={GitFork}
          title="No candidates to orchestrate"
          description="Applications will appear here with live workflow graphs once candidates apply."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-3 bg-card border border-border rounded-xl p-4 flex flex-col gap-3 shadow-xs">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-semibold text-foreground">Select Candidate</h3>
              <Badge variant="secondary">{candidates.length}</Badge>
            </div>
            <div className="space-y-1.5 overflow-y-auto max-h-[520px] pr-0.5 no-scrollbar">
              {candidates.map((c) => {
                const isSelected = selectedCandidateId === c.id;
                const status = c.status || 'pending';
                const isShortlisted = status === 'shortlist';
                const isRejected = status === 'reject';
                const isPending = status === 'pending';

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCandidateId(c.id)}
                    className={`w-full text-left p-3 rounded-lg border transition-all ${
                      isSelected
                        ? 'bg-primary/10 border-primary text-primary font-semibold shadow-xs'
                        : 'border-border hover:bg-accent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold truncate text-foreground">{c.name}</p>

                      {/* Status Tag/Badge */}
                      <span
                        className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 border ${
                          isShortlisted
                            ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20 dark:text-emerald-400'
                            : isRejected
                            ? 'bg-red-500/10 text-red-600 border-red-500/20 dark:text-red-400'
                            : 'bg-amber-500/10 text-amber-600 border-amber-500/20 dark:text-amber-400'
                        }`}
                      >
                        {isShortlisted ? 'Shortlist' : isRejected ? 'Rejected' : 'Review'}
                      </span>
                    </div>

                    <div className="flex justify-between items-center mt-2 gap-2">
                      <span className="text-[10px] bg-secondary px-1.5 py-0.5 rounded truncate max-w-[120px] text-muted-foreground">
                        {c.job_id?.title || 'Applicant'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {c.match_score != null && (
                          <span className="text-[10px] uppercase font-bold tracking-wider text-primary tabular-nums">
                            {c.match_score}%
                          </span>
                        )}
                        {c.coding_score != null && (
                          <span className="text-[10px] font-bold text-foreground bg-secondary border border-border px-1.5 py-0.5 rounded-md flex items-center gap-1 tabular-nums" title="GitHub MCP Practical Coding Score">
                            <svg className="w-2.5 h-2.5 fill-foreground shrink-0" viewBox="0 0 24 24"><path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"/></svg>
                            <span>{c.coding_score}%</span>
                          </span>
                        )}
                        {c.dsa_score != null && (
                          <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded-md flex items-center gap-1 tabular-nums" title="LeetCode MCP Algorithmic DSA Score">
                            <LeetCodeIcon className="w-2.5 h-2.5 shrink-0" />
                            <span>{c.dsa_score}%</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-6 space-y-5">
            <div className="bg-card border border-border rounded-xl p-5 shadow-xs">
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
                    <GitFork className="w-4 h-4 text-primary" />
                    Execution Graph
                  </h3>
                  {selectedCandidate && (
                    <span className="text-xs text-muted-foreground font-normal">
                      for <strong className="text-foreground">{selectedCandidate.name}</strong>
                    </span>
                  )}
                </div>

                {selectedCandidate && (
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                        selectedCandidate.status === 'shortlist'
                          ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20 dark:text-emerald-400'
                          : selectedCandidate.status === 'reject'
                          ? 'bg-red-500/10 text-red-600 border-red-500/20 dark:text-red-400'
                          : 'bg-amber-500/10 text-amber-600 border-amber-500/20 dark:text-amber-400'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          selectedCandidate.status === 'shortlist'
                            ? 'bg-emerald-500'
                            : selectedCandidate.status === 'reject'
                            ? 'bg-red-500'
                            : 'bg-amber-500'
                        }`}
                      />
                      {selectedCandidate.status === 'shortlist'
                        ? 'Candidate Shortlisted'
                        : selectedCandidate.status === 'reject'
                        ? 'Candidate Rejected'
                        : 'Review Pending'}
                    </span>
                  </div>
                )}
              </div>

              <div className="relative bg-secondary/30 rounded-xl p-4 border border-border flex flex-col gap-3">
                {[
                  { key: 'resume_parser', title: 'Resume Parser', desc: 'PDF text & URL extraction' },
                  { key: 'embedding_agent', title: 'Embedding Agent', desc: 'Semantic indexing' },
                  { 
                    key: 'matching_agent', 
                    title: 'Matching Agent', 
                    desc: 'RAG policy & resume alignment',
                    hasBranch: true
                  },
                  { key: 'shortlisting_agent', title: 'Shortlisting Agent', desc: 'Threshold evaluation' },
                  { key: 'human_approval', title: 'Human Approval', desc: 'Manual review' },
                  { key: 'interview_agent', title: 'Interview Agent', desc: 'Tech assessment' },
                  { key: 'email_agent', title: 'Email Agent', desc: 'Notifications' }
                ].map((step, idx, arr) => {
                  const Icon = STEP_ICONS[step.key] || Play;
                  let stateColor = 'bg-card border-border text-muted-foreground opacity-70';
                  let badge = 'Pending';
                  let iconColor = 'bg-secondary text-muted-foreground border-border';

                  const selectedCandidate = candidates.find(c => c.id === selectedCandidateId);
                  const isCandidateRejected = selectedCandidate?.status === 'reject';
                  const isInterviewAgentSkipped = step.key === 'interview_agent' && isCandidateRejected && selectedWorkflow && (
                    selectedWorkflow.current_state === 'email_agent' ||
                    selectedWorkflow.status === 'success' ||
                    workflowLogs.some(l => l.agent_name === 'interview_agent' && (l.status === 'skipped' || l.output?.skipped))
                  );

                  if (isInterviewAgentSkipped) {
                    stateColor = 'bg-muted/40 border-dashed border-border/80 text-muted-foreground opacity-60 line-through-none';
                    iconColor = 'bg-muted text-muted-foreground/70 border-border/80';
                    badge = 'Skipped';
                  } else if (selectedWorkflow) {
                    const sequence = arr.map(a => a.key);
                    const currentIdx = sequence.indexOf(selectedWorkflow.current_state);
                    const nodeIdx = sequence.indexOf(step.key);

                    if (selectedWorkflow.status === 'success' || nodeIdx < currentIdx) {
                      stateColor = 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-medium';
                      iconColor = 'bg-emerald-600 text-white border-emerald-600';
                      badge = 'Done';
                    } else if (nodeIdx === currentIdx) {
                      if (selectedWorkflow.status === 'running') {
                        stateColor = 'bg-blue-500/10 border-blue-500/40 text-blue-600 dark:text-blue-400 font-semibold';
                        iconColor = 'bg-blue-600 text-white border-blue-600 animate-pulse';
                        badge = 'Running';
                      } else if (selectedWorkflow.status === 'paused_approval') {
                        stateColor = 'bg-amber-500/10 border-amber-500/40 text-amber-600 dark:text-amber-400 font-semibold';
                        iconColor = 'bg-amber-500 text-white border-amber-500';
                        badge = 'Review';
                      } else if (selectedWorkflow.status === 'failed') {
                        stateColor = 'bg-destructive/10 border-destructive/40 text-destructive font-semibold';
                        iconColor = 'bg-destructive text-white border-destructive';
                        badge = 'Failed';
                      }
                    }
                  }

                  const isMatchingNode = step.key === 'matching_agent';
                  const showGitHubBranch = isMatchingNode && (selectedCandidate?.coding_score != null || selectedCandidate?.github_username);
                  const showLeetCodeBranch = isMatchingNode && (selectedCandidate?.dsa_score != null || selectedCandidate?.leetcode_username);
                  const branchHeight = (showGitHubBranch && showLeetCodeBranch) ? 'top-14 h-32' : (showGitHubBranch || showLeetCodeBranch) ? 'top-14 h-16' : 'top-11 h-4';

                  return (
                    <div key={step.key} className="relative flex flex-col gap-2">
                      <div className="relative flex items-center gap-3">
                        {idx < arr.length - 1 && (
                          <div className={`absolute left-5 ${branchHeight} w-0.5 bg-border`} />
                        )}
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center border shadow-xs shrink-0 z-[1] ${iconColor}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className={`flex-1 border px-3.5 py-2.5 rounded-lg shadow-xs transition-all flex items-center justify-between gap-2 ${stateColor}`}>
                          <div className="min-w-0">
                            <span className={`block text-xs font-semibold truncate ${isInterviewAgentSkipped ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
                              {step.title}
                            </span>
                            <span className="text-[10px] text-muted-foreground">
                              {isInterviewAgentSkipped ? 'Bypassed (candidate rejected at human review)' : step.desc}
                            </span>
                          </div>
                          <span className={`text-[10px] font-bold uppercase tracking-wider shrink-0 ${isInterviewAgentSkipped ? 'bg-muted px-2 py-0.5 rounded text-muted-foreground' : ''}`}>
                            {badge}
                          </span>
                        </div>
                      </div>

                      {/* Standalone Sub-Card for Interview Rubric Output */}
                      {step.key === 'interview_agent' && !isInterviewAgentSkipped && (badge === 'Done' || selectedCandidate?.interview_rubric) && (
                        <div className="ml-12 mr-1 my-1 p-3 rounded-xl border border-border bg-card shadow-xs flex items-center justify-between gap-3 hover:border-primary/40 transition-all">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0 shadow-2xs">
                              <MessageSquare className="w-3.5 h-3.5" />
                            </div>
                            <div className="min-w-0">
                              <span className="text-xs font-semibold text-foreground tracking-tight block">
                                Technical Assessment & Rubric
                              </span>
                              <span className="text-[11px] text-muted-foreground truncate block">
                                AI-synthesized role questions & scoring criteria
                              </span>
                            </div>
                          </div>

                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsInterviewModalOpen(true);
                            }}
                            className="h-7 px-3 text-xs flex items-center gap-1.5 shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5 text-primary" />
                            <span>View Rubric</span>
                          </Button>
                        </div>
                      )}

                      {/* Polished Professional GitHub MCP Card with Hover Breakdown */}
                      {showGitHubBranch && (
                        <div className="relative group ml-12 mr-1 my-1.5 p-3 rounded-xl border border-border bg-card shadow-xs hover:border-primary/40 hover:bg-accent/30 transition-all cursor-help">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-7 h-7 rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 flex items-center justify-center shrink-0 shadow-xs">
                                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                                  <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"/>
                                </svg>
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-semibold text-foreground tracking-tight">GitHub Code Verification</span>
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mt-0.5 truncate">
                                  <span className="font-medium text-foreground">@{selectedCandidate.github_username || 'candidate'}</span>
                                  <span>&bull;</span>
                                  <span>Empirical Code Verification</span>
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-sm font-bold text-foreground tabular-nums">
                                {selectedCandidate.coding_score != null ? `${selectedCandidate.coding_score}%` : '—'}
                              </div>
                              <span className="text-[9px] uppercase font-semibold text-muted-foreground tracking-wider block">
                                Coding Score
                              </span>
                            </div>
                          </div>

                          {/* Hover Tooltip Breakdown */}
                          <div className="absolute right-0 bottom-full mb-2 hidden group-hover:block z-50 pointer-events-none transition-opacity duration-150 animate-in fade-in zoom-in-95">
                            <GitHubScoreTooltip
                              codingScore={selectedCandidate.coding_score}
                              username={selectedCandidate.github_username}
                              metrics={selectedCandidate.github_metrics}
                            />
                          </div>
                        </div>
                      )}

                      {/* LeetCode MCP Protocol Node with Hover Breakdown */}
                      {showLeetCodeBranch && (
                        <div className="relative group ml-12 mr-1 my-1.5 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 dark:bg-amber-500/5 shadow-xs hover:border-amber-500/60 hover:bg-amber-500/15 transition-all cursor-help">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-7 h-7 rounded-lg bg-zinc-950 flex items-center justify-center shrink-0 shadow-xs p-1">
                                <LeetCodeIcon className="w-4 h-4" loopColor="text-white" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-semibold text-foreground tracking-tight">LeetCode DSA Verification</span>
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mt-0.5 truncate">
                                  <span className="font-medium text-foreground">@{selectedCandidate.leetcode_username || 'candidate'}</span>
                                  <span>&bull;</span>
                                  <span>Empirical Algorithmic Verification</span>
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-sm font-bold text-amber-600 dark:text-amber-500 tabular-nums">
                                {(selectedCandidate.dsa_score ?? selectedCandidate.leetcode_score) != null
                                  ? `${selectedCandidate.dsa_score ?? selectedCandidate.leetcode_score}%`
                                  : '—'}
                              </div>
                              <span className="text-[9px] uppercase font-semibold text-muted-foreground tracking-wider block">
                                DSA Score
                              </span>
                            </div>
                          </div>

                          {/* Hover Tooltip Breakdown */}
                          <div className="absolute right-0 bottom-full mb-2 hidden group-hover:block z-50 pointer-events-none transition-opacity duration-150 animate-in fade-in zoom-in-95">
                            <LeetCodeScoreTooltip
                              dsaScore={selectedCandidate.dsa_score ?? selectedCandidate.leetcode_score}
                              username={selectedCandidate.leetcode_username}
                              metrics={selectedCandidate.leetcode_metrics}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="lg:col-span-3 space-y-5">
            {selectedWorkflow && (
              <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Clock className="w-4 h-4 text-primary" />
                    Actions
                  </h3>
                  {selectedWorkflow && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isRetriggering || selectedWorkflow.status === 'running'}
                      onClick={handleRetriggerCurrent}
                      className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 cursor-pointer"
                      title="Re-run the entire pipeline from Step 1"
                    >
                      {isRetriggering ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RotateCw className="w-3.5 h-3.5 text-primary" />
                      )}
                      <span>Re-run</span>
                    </Button>
                  )}
                </div>

                {selectedWorkflow.status === 'paused_approval' && (
                  <div className="space-y-3">
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Paused for manual review. Approve or reject this candidate to continue pipeline execution.
                    </p>
                    <div className="flex gap-2">
                      <Button
                        className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                        onClick={() => handleApproveWorkflow('approve')}
                        loading={workflowActionLoading}
                      >
                        Approve
                      </Button>
                      <Button
                        variant="destructive"
                        className="flex-1"
                        onClick={() => handleApproveWorkflow('reject')}
                        loading={workflowActionLoading}
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                )}

                {selectedWorkflow.status === 'failed' && (
                  <div className="space-y-3">
                    <p className="text-xs text-destructive">
                      Failed at <strong>{selectedWorkflow.current_state}</strong>.
                    </p>
                    <Button className="w-full flex items-center justify-center gap-1.5" onClick={handleRetryWorkflow} loading={workflowActionLoading}>
                      <RotateCw className="w-3.5 h-3.5" />
                      Retry Node
                    </Button>
                  </div>
                )}

                {selectedWorkflow.status === 'success' && (
                  <div className="space-y-3">
                    <p className="text-xs text-emerald-600 bg-emerald-500/10 p-3 rounded-lg border border-emerald-500/20 font-medium flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      Workflow completed successfully.
                    </p>
                    <Button
                      variant="outline"
                      disabled={isRetriggering}
                      onClick={handleRetriggerCurrent}
                      className="w-full flex items-center justify-center gap-1.5 text-xs h-8 hover:bg-accent cursor-pointer"
                    >
                      {isRetriggering ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RotateCw className="w-3.5 h-3.5 text-primary" />
                      )}
                      <span>Re-run Full Pipeline</span>
                    </Button>
                  </div>
                )}

                {selectedWorkflow.status === 'running' && (
                  <div className="flex items-center gap-2 bg-blue-500/10 p-3 rounded-lg border border-blue-500/20 text-blue-600 font-medium text-xs">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-500 shrink-0" />
                    Agents are actively screening…
                  </div>
                )}
              </div>
            )}

            {/* Live Log Stream Terminal */}
            <div className="bg-slate-950 text-slate-100 rounded-xl shadow-md overflow-hidden flex flex-col h-[320px] border border-border/80">
              <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Terminal className="w-3.5 h-3.5 text-slate-400" />
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Live Log Stream</h3>
                </div>
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              </div>
              <div className="flex-1 p-3.5 font-mono text-[11px] leading-relaxed overflow-y-auto space-y-2 no-scrollbar">
                {workflowLogs.length > 0 ? (
                  workflowLogs.map((log, idx) => (
                    <div key={log.id || idx} className="border-b border-slate-800/80 pb-2">
                      <div className="flex justify-between items-center text-[10px] opacity-75">
                        <span className="text-amber-400 font-semibold">{log.agent_name?.toUpperCase()}</span>
                        <span className={
                          log.status === 'success' ? 'text-emerald-400' :
                          log.status === 'skipped' ? 'text-slate-400 font-semibold' :
                          'text-red-400 font-semibold'
                        }>
                          {log.status?.toUpperCase()}
                        </span>
                      </div>
                      <p className="text-slate-300 whitespace-pre-wrap mt-0.5 break-all">
                        {log.status === 'success'
                          ? JSON.stringify(log.output?.data || log.output || {}, null, 1)
                          : log.error || 'Unknown Error'}
                      </p>
                    </div>
                  ))
                ) : (
                  <p className="text-center py-10 text-slate-500 italic">No execution logs yet.</p>
                )}
              </div>
            </div>

            <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
              <h3 className="text-sm font-semibold text-foreground mb-3">System Config</h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between items-center py-2 border-b border-border/60 gap-2">
                  <span className="text-muted-foreground">LLM Provider</span>
                  <span className="font-medium bg-secondary px-2 py-0.5 rounded text-right text-foreground">
                    {llmSettings?.provider === 'ollama' ? `Ollama (${llmSettings?.ollamaModel})` : 'OpenRouter Cloud'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-2 border-b border-border/60">
                  <span className="text-muted-foreground">Auto-Approval</span>
                  <span className={`font-semibold px-2 py-0.5 rounded ${autoApproval.enabled ? 'bg-amber-500/10 text-amber-600' : 'bg-muted text-muted-foreground'}`}>
                    {autoApproval.enabled ? `Active (≥${autoApproval.threshold}%)` : 'Disabled'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-2 border-b border-border/60">
                  <span className="text-muted-foreground">Persistence</span>
                  <span className="font-medium bg-emerald-500/10 text-emerald-600 px-2 py-0.5 rounded">PostgreSQL</span>
                </div>
                <div className="flex justify-between items-center py-2">
                  <span className="text-muted-foreground">Checkpoints</span>
                  <span className="font-medium text-foreground">Every step</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Candidate Interview Rubric & Questions Modal */}
      <InterviewModal
        isOpen={isInterviewModalOpen}
        onClose={() => setIsInterviewModalOpen(false)}
        candidate={candidates.find(c => c.id === selectedCandidateId)}
        jobTitle={candidates.find(c => c.id === selectedCandidateId)?.job_id?.title}
      />
    </div>
  );
}