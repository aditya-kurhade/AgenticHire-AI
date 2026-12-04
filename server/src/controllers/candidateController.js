const fs = require('fs');
const { z } = require('zod');
const { pool } = require('../config/db');
const HiringWorkflowEngine = require('../workflows/hiringWorkflow');

const candidateSchema = z.object({
  name: z.string().min(1, 'Name is required').trim(),
  email: z.string().email('Invalid email address').trim().toLowerCase(),
  phone: z.string().optional().default(''),
  github_url: z.string().optional().default(''),
  leetcode_url: z.string().optional().default(''),
  jobId: z.string().min(1, 'Job ID is required')
});

/**
 * @desc    Public route to upload a resume and apply for a job
 * @route   POST /api/candidates/upload
 * @access  Public
 */
const uploadCandidate = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'Please upload a resume file' });
    }

    const validationResult = candidateSchema.safeParse(req.body);
    if (!validationResult.success) {
      if (fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      const errorMsg = validationResult.error.issues.map(err => err.message).join(', ');
      return res.status(400).json({ success: false, error: errorMsg });
    }

    const { name, email, phone, github_url, leetcode_url, jobId } = validationResult.data;

    // Verify Job exists and is active
    const jobRes = await pool.query(`SELECT * FROM jobs WHERE id = $1`, [jobId]);
    const job = jobRes.rows[0];
    if (!job) {
      if (fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      return res.status(404).json({ success: false, error: 'Target job specification not found' });
    }

    if (job.status === 'inactive') {
      if (fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      return res.status(400).json({
        success: false,
        error: 'This job opening is currently inactive and no longer accepting new applications.'
      });
    }

    const cleanHandle = github_url ? (github_url.match(/github\.com\/([a-zA-Z0-9_\-]+)/i)?.[1] || github_url.replace(/^@/, '').trim()) : null;
    const cleanLeetcodeHandle = leetcode_url ? (leetcode_url.match(/leetcode\.(?:com|cn)\/(?:u\/)?([a-zA-Z0-9_\-]+)/i)?.[1] || leetcode_url.replace(/^@/, '').trim()) : null;

    const candRes = await pool.query(
      `INSERT INTO candidates (name, email, phone, github_url, github_username, leetcode_url, leetcode_username, resume_url, resume_path, job_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending')
       RETURNING *`,
      [
        name,
        email,
        phone || '',
        github_url || '',
        cleanHandle,
        leetcode_url || '',
        cleanLeetcodeHandle,
        `/uploads/${req.file.filename}`,
        `/uploads/${req.file.filename}`,
        job.id
      ]
    );
    const candidate = candRes.rows[0];

    const wfRes = await pool.query(
      `INSERT INTO workflows (candidate_id, job_id, current_step, current_state, status)
       VALUES ($1, $2, 'resume_parser', 'resume_parser', 'running')
       RETURNING *`,
      [candidate.id, job.id]
    );
    const workflow = wfRes.rows[0];

    HiringWorkflowEngine.execute(workflow.id).catch(err => {
      console.error(`Background workflow run error for candidate ${candidate.id}:`, err.message);
    });

    return res.status(201).json({
      success: true,
      message: 'Application submitted successfully',
      data: candidate,
      workflowId: workflow.id
    });
  } catch (error) {
    console.error('Candidate upload error:', error.message);
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    return res.status(500).json({ success: false, error: error.message || 'Server error' });
  }
};

/**
 * @desc    List all candidate applications (optionally filtered by jobId)
 * @route   GET /api/candidates
 * @access  Private (Recruiter only)
 */
const getCandidates = async (req, res) => {
  try {
    const { jobId } = req.query;
    const hasFilter = jobId && jobId !== 'all';

    const query = `
      SELECT c.*, c.leetcode_score AS dsa_score,
        json_build_object(
          'id', j.id,
          'title', j.title,
          'min_experience', j.min_experience,
          'required_skills', j.required_skills
        ) AS job_id
      FROM candidates c
      LEFT JOIN jobs j ON c.job_id = j.id
      ${hasFilter ? 'WHERE c.job_id = $1' : ''}
      ORDER BY c.created_at DESC
    `;

    const result = await pool.query(query, hasFilter ? [jobId] : []);

    return res.status(200).json({
      success: true,
      count: result.rows.length,
      data: result.rows
    });
  } catch (error) {
    console.error('List candidates error:', error.message);
    return res.status(500).json({ success: false, error: 'Server error' });
  }
};

/**
 * @desc    Get candidate details by ID
 * @route   GET /api/candidates/:id
 * @access  Private (Recruiter only)
 */
const getCandidateById = async (req, res) => {
  try {
    const query = `
      SELECT c.*, c.leetcode_score AS dsa_score,
        json_build_object(
          'id', j.id,
          'title', j.title,
          'min_experience', j.min_experience,
          'required_skills', j.required_skills,
          'preferred_skills', j.preferred_skills,
          'description', j.description
        ) AS job_id
      FROM candidates c
      LEFT JOIN jobs j ON c.job_id = j.id
      WHERE c.id = $1
    `;
    const result = await pool.query(query, [req.params.id]);
    const candidate = result.rows[0];

    if (!candidate) {
      return res.status(404).json({ success: false, error: 'Candidate not found' });
    }
    return res.status(200).json({
      success: true,
      data: candidate
    });
  } catch (error) {
    console.error('Get candidate error:', error.message);
    return res.status(500).json({ success: false, error: 'Server error' });
  }
};

/**
 * @desc    Batch update candidate status (shortlist or reject)
 * @route   POST /api/candidates/batch-status
 * @access  Private (Recruiter only)
 */
const batchUpdateStatus = async (req, res) => {
  try {
    const { candidateIds, status } = req.body;
    if (!Array.isArray(candidateIds) || candidateIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Please provide candidateIds array' });
    }
    if (!['shortlist', 'reject', 'pending'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Invalid status. Must be shortlist, reject, or pending.' });
    }

    const result = await pool.query(
      `UPDATE candidates SET status = $1 WHERE id = ANY($2::int[])`,
      [status, candidateIds.map(Number)]
    );

    return res.status(200).json({
      success: true,
      message: `Updated status to '${status}' for ${result.rowCount} candidates`,
      modifiedCount: result.rowCount
    });
  } catch (error) {
    console.error('Batch update status error:', error.message);
    return res.status(500).json({ success: false, error: error.message || 'Server error' });
  }
};

/**
 * @desc    Batch re-trigger recruitment workflow for candidates
 * @route   POST /api/candidates/batch-retrigger
 * @access  Private (Recruiter only)
 */
const batchRetrigger = async (req, res) => {
  try {
    const { candidateIds } = req.body;
    if (!Array.isArray(candidateIds) || candidateIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Please provide candidateIds array' });
    }

    const retriggered = [];
    for (const candidateId of candidateIds) {
      try {
        const wf = await HiringWorkflowEngine.retrigger(candidateId);
        retriggered.push({ candidateId, workflowId: wf.id, success: true });
      } catch (err) {
        console.error(`Failed to retrigger candidate ${candidateId}:`, err.message);
        retriggered.push({ candidateId, error: err.message, success: false });
      }
    }

    return res.status(200).json({
      success: true,
      message: `Re-triggered pipeline for ${retriggered.filter(r => r.success).length} candidates`,
      results: retriggered
    });
  } catch (error) {
    console.error('Batch retrigger error:', error.message);
    return res.status(500).json({ success: false, error: error.message || 'Server error' });
  }
};

module.exports = {
  uploadCandidate,
  getCandidates,
  getCandidateById,
  batchUpdateStatus,
  batchRetrigger
};
