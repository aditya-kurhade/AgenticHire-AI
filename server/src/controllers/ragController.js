const { RAGService, Retriever, Indexer } = require('../rag/ragService');
const { pool } = require('../config/db');
const { callOpenRouter } = require('../utils/llmClient');

/**
 * @desc    Get all indexed hiring policies
 * @route   GET /api/rag/policies
 * @access  Private (Recruiter)
 */
const getPoliciesController = async (req, res) => {
  try {
    const { category, jobId } = req.query;
    const conditions = [];
    const params = [];

    if (category && category !== 'all') {
      params.push(category);
      conditions.push(`p.category = $${params.length}`);
    }
    if (jobId && jobId !== 'all') {
      params.push(jobId);
      conditions.push(`p.job_id = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const query = `
      SELECT p.id, p.document_id AS "documentId", p.title, p.text, p.category,
             p.indexed_chunks AS "indexedChunks", p.last_indexed_at AS "lastIndexedAt",
             p.created_by AS "createdBy", p.created_at AS "createdAt",
             CASE WHEN j.id IS NOT NULL THEN json_build_object('id', j.id, 'title', j.title) ELSE NULL END AS "jobId"
      FROM policies p
      LEFT JOIN jobs j ON p.job_id = j.id
      ${whereClause}
      ORDER BY p.created_at DESC
    `;

    const result = await pool.query(query, params);
    return res.status(200).json({
      success: true,
      count: result.rows.length,
      data: result.rows
    });
  } catch (error) {
    console.error('getPoliciesController error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
};

/**
 * @desc    Upload & index a new hiring policy into Qdrant & MongoDB
 * @route   POST /api/rag/policies
 * @access  Private (Recruiter)
 */
const indexPolicyController = async (req, res) => {
  try {
    const { policyId, title, text, category, jobId } = req.body;

    if (!title || !text) {
      return res.status(400).json({
        success: false,
        error: 'Policy title and text are required'
      });
    }

    const documentId = policyId || title.toLowerCase().replace(/[^a-z0-9]/g, '-').slice(0, 50) + '-' + Date.now().toString(36);
    const result = await RAGService.indexPolicy(documentId, text, {
      title,
      category: category || 'general',
      jobId: jobId || null,
      createdBy: req.user ? req.user.id : 'system'
    });

    // Upsert or save in PostgreSQL policies table
    const upsertQuery = `
      INSERT INTO policies (document_id, title, text, category, job_id, indexed_chunks, last_indexed_at, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7)
      ON CONFLICT (document_id) DO UPDATE SET
        title = EXCLUDED.title,
        text = EXCLUDED.text,
        category = EXCLUDED.category,
        job_id = EXCLUDED.job_id,
        indexed_chunks = EXCLUDED.indexed_chunks,
        last_indexed_at = NOW()
      RETURNING id, document_id AS "documentId", title, text, category,
                job_id AS "jobId", indexed_chunks AS "indexedChunks",
                last_indexed_at AS "lastIndexedAt", created_by AS "createdBy"
    `;
    const dbRes = await pool.query(upsertQuery, [
      documentId,
      title,
      text,
      category || 'general',
      jobId || null,
      result.indexedChunks || 1,
      req.user?.name || req.user?.email || 'recruiter'
    ]);
    const policyDoc = dbRes.rows[0];

    return res.status(201).json({
      success: true,
      message: `Policy '${title}' successfully indexed into RAG vector database`,
      data: policyDoc
    });
  } catch (error) {
    console.error('indexPolicyController error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
};

/**
 * @desc    Delete a hiring policy from Qdrant vector database and MongoDB
 * @route   DELETE /api/rag/policies/:documentId
 * @access  Private (Recruiter)
 */
const deletePolicyController = async (req, res) => {
  try {
    const { documentId } = req.params;

    if (!documentId) {
      return res.status(400).json({ success: false, error: 'Document ID is required' });
    }

    // 1. Delete vectors from Qdrant policies collection
    await Indexer.deleteDocument('policies', documentId);

    // 2. Delete record from PostgreSQL
    await pool.query(`DELETE FROM policies WHERE document_id = $1`, [documentId]);

    return res.status(200).json({
      success: true,
      message: `Policy '${documentId}' deleted successfully from vector index and database`
    });
  } catch (error) {
    console.error('deletePolicyController error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
};

/**
 * @desc    Update and automatically re-index a hiring policy
 * @route   PUT /api/rag/policies/:documentId
 * @access  Private (Recruiter)
 */
const updatePolicyController = async (req, res) => {
  try {
    const { documentId } = req.params;
    const { title, text, category, jobId } = req.body;

    const findRes = await pool.query(`SELECT * FROM policies WHERE document_id = $1`, [documentId]);
    const policy = findRes.rows[0];
    if (!policy) {
      return res.status(404).json({ success: false, error: 'Policy not found' });
    }

    const newTitle = title ? title.trim() : policy.title;
    const newText = text ? text.trim() : policy.text;
    const newCategory = category || policy.category;
    const newJobId = jobId !== undefined ? (jobId || null) : policy.job_id;

    // 1. Delete previous chunks for this document in Qdrant
    await Indexer.deleteDocument('policies', documentId);

    // 2. Re-index new text & metadata into Qdrant
    const result = await RAGService.indexPolicy(documentId, newText, {
      title: newTitle,
      category: newCategory,
      jobId: newJobId ? newJobId.toString() : null,
      createdBy: policy.created_by || (req.user ? req.user.id : 'recruiter')
    });

    const indexedChunks = result.indexedChunks || 1;
    await pool.query(
      `UPDATE policies SET title = $1, text = $2, category = $3, job_id = $4, indexed_chunks = $5, last_indexed_at = NOW()
       WHERE document_id = $6`,
      [newTitle, newText, newCategory, newJobId, indexedChunks, documentId]
    );

    const popRes = await pool.query(
      `SELECT p.id AS _id, p.id, p.document_id AS "documentId", p.title, p.text, p.category,
              p.indexed_chunks AS "indexedChunks", p.last_indexed_at AS "lastIndexedAt",
              CASE WHEN j.id IS NOT NULL THEN json_build_object('id', j.id, 'title', j.title) ELSE NULL END AS "jobId"
       FROM policies p LEFT JOIN jobs j ON p.job_id = j.id WHERE p.document_id = $1`,
      [documentId]
    );

    return res.status(200).json({
      success: true,
      message: `Policy '${newTitle}' updated and re-indexed into Qdrant (${indexedChunks} chunks).`,
      data: popRes.rows[0]
    });
  } catch (error) {
    console.error('updatePolicyController error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
};

/**
 * @desc    Re-index an existing policy in Qdrant
 * @route   POST /api/rag/policies/:documentId/reindex
 * @access  Private (Recruiter)
 */
const reindexPolicyController = async (req, res) => {
  try {
    const { documentId } = req.params;

    const findRes = await pool.query(`SELECT * FROM policies WHERE document_id = $1`, [documentId]);
    const policy = findRes.rows[0];
    if (!policy) {
      return res.status(404).json({ success: false, error: 'Policy not found' });
    }

    // Re-index into Qdrant
    const result = await RAGService.indexPolicy(policy.document_id, policy.text, {
      title: policy.title,
      category: policy.category,
      jobId: policy.job_id ? policy.job_id.toString() : null,
      createdBy: policy.created_by
    });

    const indexedChunks = result.indexedChunks || 1;
    const updRes = await pool.query(
      `UPDATE policies SET indexed_chunks = $1, last_indexed_at = NOW() WHERE document_id = $2
       RETURNING id, document_id AS "documentId", title, text, category, indexed_chunks AS "indexedChunks", last_indexed_at AS "lastIndexedAt"`,
      [indexedChunks, documentId]
    );

    return res.status(200).json({
      success: true,
      message: `Policy '${policy.title}' successfully re-indexed into Qdrant (${result.indexedChunks} chunks)`,
      data: updRes.rows[0]
    });
  } catch (error) {
    console.error('reindexPolicyController error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
};

/**
 * @desc    Test RAG semantic vector search on policies or resumes
 * @route   POST /api/rag/search
 * @access  Private (Recruiter)
 */
const searchRagController = async (req, res) => {
  try {
    const {
      collection = 'policies',
      query,
      topK = 5,
      minSimilarity = 0.45,
      jobId,
      generateAnswer = true,
      analysisStyle = 'comprehensive'
    } = req.body;

    if (!query) {
      return res.status(400).json({ success: false, error: 'Query text is required' });
    }

    // Build Qdrant metadata filter if jobId is specified
    let filter = undefined;
    if (jobId && jobId !== 'all') {
      filter = {
        must: [
          {
            key: 'jobId',
            match: { value: String(jobId) }
          }
        ]
      };
    }

    // Ensure local in-memory store has candidates from PostgreSQL if store is empty
    if (collection === 'resumes') {
      const inMemory = Indexer.getInMemoryStore();
      if (!inMemory.resumes || inMemory.resumes.length === 0) {
        console.log('🔄 [RAG Pre-warm] In-memory store empty. Loading candidates from PostgreSQL...');
        const candRes = await pool.query(`SELECT * FROM candidates LIMIT 50`);
        for (const candidate of candRes.rows) {
          const parsed = candidate.parsed_resume_json || {};
          const text = [
            `Candidate Name: ${candidate.name || ''}`,
            `Skills: ${(parsed.skills || candidate.matched_skills || []).join(', ')}`,
            `Experience: ${parsed.experience || candidate.match_score || 0} years`,
            `Education: ${parsed.education || ''}`,
            `Summary: ${parsed.summary || ''}`
          ].join('\n');

          await Indexer.indexDocument('resumes', candidate.id.toString(), text, {
            candidateId: candidate.id.toString(),
            jobId: candidate.job_id ? candidate.job_id.toString() : '',
            candidateName: candidate.name,
            email: candidate.email
          }).catch(() => { });
        }
      }
    }

    let results = await Retriever.retrieve(collection, query, {
      topK: Number(topK),
      minSimilarity: Number(minSimilarity),
      filter
    });

    // If 0 results were found in vector DB (e.g. resumes were parsed before RAG or Qdrant was empty),
    // automatically sync existing candidates from MongoDB so the query produces real results.
    if (results.length === 0 && collection === 'resumes') {
      const hasJob = jobId && jobId !== 'all';
      const candRes = await pool.query(
        hasJob ? `SELECT * FROM candidates WHERE job_id = $1 LIMIT 10` : `SELECT * FROM candidates LIMIT 10`,
        hasJob ? [jobId] : []
      );
      const candidates = candRes.rows;
      console.log(`🔄 [RAG Sync] Found ${candidates.length} candidates in PostgreSQL matching filter for on-the-fly indexing.`);

      if (candidates.length > 0) {
        // Index them on the fly into RAG
        for (const candidate of candidates) {
          const parsed = candidate.parsed_resume_json || {};
          const text = [
            `Candidate Name: ${candidate.name}`,
            `Skills: ${(parsed.skills || candidate.matched_skills || []).join(', ')}`,
            `Experience: ${parsed.experience || 0} years`,
            `Education: ${parsed.education || ''}`,
            `Summary: ${parsed.summary || ''}`
          ].join('\n');

          await Indexer.indexDocument('resumes', candidate.id.toString(), text, {
            candidateId: candidate.id.toString(),
            jobId: candidate.job_id ? candidate.job_id.toString() : '',
            candidateName: candidate.name,
            email: candidate.email
          }).catch((err) => {
            console.warn(`[RAG Sync Error] ${err.message}`);
          });
        }

        // Retry retrieval with more permissive minimum similarity threshold
        const relaxedThreshold = Math.min(Number(minSimilarity), 0.40);
        results = await Retriever.retrieve(collection, query, {
          topK: Number(topK),
          minSimilarity: relaxedThreshold,
          filter
        });
      }
    }

    // Step 2: Augmentation & LLM Generation Phase (OpenRouter API)
    let generation = null;
    if (generateAnswer && query.trim()) {
      const genStart = Date.now();
      try {
        const domainLabel = collection === 'resumes' ? 'Candidate Resumes & Engineering Profiles' : 'Organizational Hiring Policies & Rubrics';
        const formattedContext = results.length > 0
          ? RAGService.formatContextForPrompt(results, `RETRIEVED ${domainLabel.toUpperCase()}`)
          : 'No semantic vector chunks matched the minimum similarity threshold in the vector database.';

        const systemPrompt = `You are the Senior AI Hiring Architect and RAG Intelligence Analyst for AgenticHire-AI.
Your role is to perform Retrieval-Augmented Generation (RAG) by answering the recruiter's prompt grounded strictly in the provided retrieved context.

Guidelines:
1. Grounding & Citations: Base your synthesis entirely on the provided CONTEXT ITEMS. Explicitly cite sources inline using format [Item 1], [Item 2], etc.
2. Structure:
   - **Executive Synthesis**: A clear, direct answer to the query (2-3 punchy sentences).
   - **Key Grounded Findings**: Bullet points detailing specific competencies, policy mandates, or qualifications found in the context with citations.
   - **Strategic Guidance / Recommended Actions**: Actionable next steps for the recruiter (e.g. key interview questions to ask, areas needing further verification, or alignment with rubric standards).
3. Faithfulness: If the context is partial or does not contain sufficient details to answer certain aspects of the query, explicitly state what is missing. Never hallucinate or assume unverified information.
4. Tone: Highly professional, objective, recruiter-focused, crisp.`;

        const userPrompt = `### RECRUITER QUERY ###
"${query.trim()}"

### TARGET COLLECTION ###
${domainLabel} (${results.length} vector chunks retrieved via cosine similarity)

### ANALYSIS PREFERENCE ###
${analysisStyle === 'interview_questions' ? 'Focus heavily on probing interview questions and verification angles based on the retrieved context.' : analysisStyle === 'gap_analysis' ? 'Focus on technical qualification gaps and compliance risks relative to the query.' : 'Comprehensive executive summary, grounded findings with citations, and recruiter recommendations.'}

${formattedContext}

Please deliver your grounded analysis:`;

        const answer = await callOpenRouter(systemPrompt, userPrompt, {
          temperature: 0.2,
          max_tokens: 1200
        });

        const genDuration = Date.now() - genStart;
        generation = {
          answer,
          model: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct',
          provider: 'OpenRouter Cloud',
          latencyMs: genDuration,
          retrievalCount: results.length,
          grounded: results.length > 0
        };
      } catch (genError) {
        console.error('⚠️ [RAG Generation Error via OpenRouter]:', genError.message);
        generation = {
          answer: null,
          error: genError.message || 'OpenRouter LLM generation was temporarily unavailable.',
          model: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct',
          provider: 'OpenRouter Cloud',
          grounded: false
        };
      }
    }

    return res.status(200).json({
      success: true,
      count: results.length,
      data: results,
      generation
    });
  } catch (error) {
    console.error('searchRagController error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
};

module.exports = {
  indexPolicyController,
  searchRagController,
  getPoliciesController,
  updatePolicyController,
  deletePolicyController,
  reindexPolicyController
};

