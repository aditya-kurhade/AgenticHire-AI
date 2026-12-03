const { pool } = require('../config/db');

/**
 * @desc    Create a new job specification
 * @route   POST /api/jobs
 * @access  Private (Recruiter only)
 */
const createJob = async (req, res) => {
  const { title, description, required_skills, preferred_skills, min_experience, workflow_spec_id, status } = req.body;

  try {
    const query = `
      INSERT INTO jobs (title, description, required_skills, preferred_skills, min_experience, workflow_spec_id, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `;
    const values = [
      title,
      description,
      JSON.stringify(required_skills || []),
      JSON.stringify(preferred_skills || []),
      min_experience || 0,
      workflow_spec_id || 'default-hiring-workflow',
      status || 'active'
    ];

    const result = await pool.query(query, values);

    return res.status(201).json({
      success: true,
      data: result.rows[0]
    });
  } catch (error) {
    console.error('Create job error:', error.message);
    return res.status(500).json({ success: false, error: 'Server error' });
  }
};

/**
 * @desc    Get all jobs
 * @route   GET /api/jobs
 * @access  Public
 */
const getJobs = async (req, res) => {
  try {
    const query = `SELECT * FROM jobs ORDER BY created_at DESC`;
    const result = await pool.query(query);
    return res.status(200).json({
      success: true,
      count: result.rows.length,
      data: result.rows
    });
  } catch (error) {
    console.error('List jobs error:', error.message);
    return res.status(500).json({ success: false, error: 'Server error' });
  }
};

/**
 * @desc    Get a single job specification by ID
 * @route   GET /api/jobs/:id
 * @access  Public
 */
const getJobById = async (req, res) => {
  try {
    const query = `SELECT * FROM jobs WHERE id = $1`;
    const result = await pool.query(query, [req.params.id]);
    const job = result.rows[0];

    if (!job) {
      return res.status(404).json({ success: false, error: 'Job not found' });
    }
    return res.status(200).json({
      success: true,
      data: job
    });
  } catch (error) {
    console.error('Get job error:', error.message);
    return res.status(500).json({ success: false, error: 'Server error' });
  }
};

/**
 * @desc    Update a job specification
 * @route   PUT /api/jobs/:id
 * @access  Private (Recruiter only)
 */
const updateJob = async (req, res) => {
  const { title, description, required_skills, preferred_skills, min_experience, workflow_spec_id, status } = req.body;

  try {
    const findResult = await pool.query(`SELECT * FROM jobs WHERE id = $1`, [req.params.id]);
    const job = findResult.rows[0];
    if (!job) {
      return res.status(404).json({ success: false, error: 'Job not found' });
    }

    const updateQuery = `
      UPDATE jobs
      SET title = $1,
          description = $2,
          required_skills = $3,
          preferred_skills = $4,
          min_experience = $5,
          workflow_spec_id = $6,
          status = $7
      WHERE id = $8
      RETURNING *
    `;
    const values = [
      title !== undefined ? title : job.title,
      description !== undefined ? description : job.description,
      JSON.stringify(required_skills !== undefined ? required_skills : job.required_skills),
      JSON.stringify(preferred_skills !== undefined ? preferred_skills : job.preferred_skills),
      min_experience !== undefined ? min_experience : job.min_experience,
      workflow_spec_id !== undefined ? workflow_spec_id : job.workflow_spec_id,
      status !== undefined ? status : job.status,
      req.params.id
    ];

    const updated = await pool.query(updateQuery, values);

    return res.status(200).json({
      success: true,
      data: updated.rows[0]
    });
  } catch (error) {
    console.error('Update job error:', error.message);
    return res.status(500).json({ success: false, error: 'Server error' });
  }
};

module.exports = {
  createJob,
  getJobs,
  getJobById,
  updateJob
};
