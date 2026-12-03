const { pool } = require('../config/db');

/**
 * @desc    Get aggregate recruiter analytics for candidates and workflows
 * @route   GET /api/analytics
 * @access  Private (Recruiter only)
 */
const getAnalytics = async (req, res) => {
  try {
    const { jobId } = req.query;
    const hasJobFilter = jobId && jobId !== 'all';

    const candWhere = hasJobFilter ? `WHERE job_id = $1` : ``;
    const candParams = hasJobFilter ? [jobId] : [];

    const candStatsQuery = `
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status = 'shortlist')::int AS shortlist,
        COUNT(*) FILTER (WHERE status = 'hold')::int AS hold,
        COUNT(*) FILTER (WHERE status = 'reject')::int AS reject,
        COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
        COALESCE(ROUND(AVG(match_score)), 0)::int AS avg_score
      FROM candidates
      ${candWhere}
    `;
    const candRes = await pool.query(candStatsQuery, candParams);
    const c = candRes.rows[0];

    const wfWhere = hasJobFilter ? `WHERE job_id = $1` : ``;
    const wfStatsQuery = `
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status = 'success')::int AS success,
        COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
        COUNT(*) FILTER (WHERE status = 'running')::int AS running,
        COUNT(*) FILTER (WHERE status = 'paused_approval')::int AS paused
      FROM workflows
      ${wfWhere}
    `;
    const wfRes = await pool.query(wfStatsQuery, candParams);
    const w = wfRes.rows[0];

    const shortlistRate = c.total > 0 ? Math.round((c.shortlist / c.total) * 100) : 0;
    const completionRate = w.total > 0 ? Math.round((w.success / w.total) * 100) : 0;

    return res.status(200).json({
      success: true,
      data: {
        totalCandidates: c.total,
        avgMatchScore: c.avg_score,
        rates: {
          shortlist: shortlistRate,
          completion: completionRate
        },
        candidatesByStatus: {
          shortlist: c.shortlist,
          hold: c.hold,
          reject: c.reject,
          pending: c.pending
        },
        workflowsByStatus: {
          success: w.success,
          failed: w.failed,
          running: w.running,
          paused: w.paused
        }
      }
    });
  } catch (error) {
    console.error('Analytics aggregation error:', error.message);
    return res.status(500).json({ success: false, error: 'Server error' });
  }
};

module.exports = {
  getAnalytics
};
