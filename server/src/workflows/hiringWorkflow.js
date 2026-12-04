const fs = require('fs');
const path = require('path');
const specLoader = require('../utils/specLoader');
const { pool } = require('../config/db');
const { broadcast } = require('../services/websocketServer');

// Simple raw SQL helpers for workflow persistence
async function saveWorkflow(w) {
  await pool.query(
    `UPDATE workflows SET status = $1, current_step = $2, current_state = $2, requires_approval = $3, approval_status = $4, mcp_telemetry = $5, updated_at = NOW() WHERE id = $6`,
    [w.status, w.current_state || w.current_step, !!w.requires_approval, w.approval_status || 'pending', JSON.stringify(w.mcp_telemetry || {}), w.id]
  );
  return w;
}

async function saveCandidate(c) {
  await pool.query(
    `UPDATE candidates SET parsed_resume_json = $1, match_score = $2, coding_score = $3, leetcode_score = $4, matched_skills = $5, missing_skills = $6, ai_summary = $7, status = $8, github_metrics = $9, leetcode_metrics = $10, interview_questions = $11 WHERE id = $12`,
    [
      JSON.stringify(c.parsed_resume_json || {}),
      c.match_score || 0,
      c.coding_score ?? null,
      c.dsa_score ?? c.leetcode_score ?? null,
      JSON.stringify(c.matched_skills || []),
      JSON.stringify(c.missing_skills || []),
      c.ai_summary || '',
      c.status || 'pending',
      JSON.stringify(c.github_metrics || {}),
      JSON.stringify(c.leetcode_metrics || {}),
      JSON.stringify(c.interview_questions || []),
      c.id
    ]
  );
  return c;
}

async function createWorkflowLog({ workflow_id, agent_name, input, output, status, error }) {
  const res = await pool.query(
    `INSERT INTO workflow_logs (workflow_id, step, agent_name, input, output, status, error, message)
     VALUES ($1, $2, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [workflow_id, agent_name, JSON.stringify(input || {}), JSON.stringify(output || {}), status || 'info', error || null, error || `${agent_name} ${status}`]
  );
  return res.rows[0];
}

// Import AI Agents
const ResumeParserAgent = require('../agents/resumeParserAgent');
const EmbeddingAgent = require('../agents/embeddingAgent');
const MatchingAgent = require('../agents/matchingAgent');
const ShortlistingAgent = require('../agents/shortlistingAgent');
const InterviewAgent = require('../agents/interviewAgent');
const EmailAgent = require('../agents/emailAgent');
const githubMcpConnector = require('../mcp/githubMcp/githubMcpConnector');
const leetcodeMcpConnector = require('../mcp/leetcodeMcp/leetcodeMcpConnector');

// Global workflow automation settings state (can be changed dynamically from dashboard toggle)
let globalWorkflowConfig = {
  autoApprovalEnabled: process.env.AUTO_APPROVAL_ENABLED === 'true' || false,
  autoApprovalThreshold: Number(process.env.AUTO_APPROVAL_THRESHOLD) || 80
};

class HiringWorkflowEngine {
  static getAutomationConfig() {
    return { ...globalWorkflowConfig };
  }

  static setAutomationConfig(newConfig) {
    if (typeof newConfig.autoApprovalEnabled === 'boolean') {
      globalWorkflowConfig.autoApprovalEnabled = newConfig.autoApprovalEnabled;
    }
    if (typeof newConfig.autoApprovalThreshold === 'number') {
      globalWorkflowConfig.autoApprovalThreshold = newConfig.autoApprovalThreshold;
    }
    console.log('🤖 [WorkflowEngine] Updated Automation Config:', globalWorkflowConfig);
    return { ...globalWorkflowConfig };
  }
  /**
   * Helper function to execute an agent function with retry logic.
   */
  static async runWithRetry(agentName, agentFn, input, workflowId) {
    const retryPolicy = specLoader.runRetryPolicy ? specLoader.runRetryPolicy() : specLoader.loadRetryPolicy();
    const maxRetries = retryPolicy.max_retries || 3;
    const retryDelay = retryPolicy.retry_delay_ms || 5000;

    let attempt = 0;
    while (attempt < maxRetries) {
      try {
        console.log(`[Workflow ${workflowId}] Executing node '${agentName}' (Attempt ${attempt + 1}/${maxRetries})...`);
        broadcast('workflow:node_start', {
          workflowId: String(workflowId),
          node: agentName,
          attempt: attempt + 1,
          status: 'running'
        });

        const output = await agentFn(input);
        
        // Log successful execution
        const logEntry = await createWorkflowLog({
          workflow_id: workflowId,
          agent_name: agentName,
          input,
          output,
          status: 'success'
        });

        broadcast('workflow:node_success', {
          workflowId: String(workflowId),
          node: agentName,
          log: logEntry,
          status: 'success'
        });

        return output;
      } catch (error) {
        attempt++;
        console.error(`[Workflow ${workflowId}] Node '${agentName}' failed on attempt ${attempt}:`, error.message);
        
        if (attempt >= maxRetries) {
          // Log final failure
          const failLog = await createWorkflowLog({
            workflow_id: workflowId,
            agent_name: agentName,
            input,
            status: 'failed',
            error: error.message
          });

          broadcast('workflow:node_failed', {
            workflowId: String(workflowId),
            node: agentName,
            error: error.message,
            log: failLog,
            status: 'failed'
          });
          throw error;
        }

        // Wait before retry
        await new Promise(resolve => setTimeout(resolve, retryDelay));
      }
    }
  }

  /**
   * Starts or resumes a workflow execution.
   */
  static async execute(workflowId) {
    const wfRes = await pool.query(`SELECT * FROM workflows WHERE id = $1`, [workflowId]);
    const workflow = wfRes.rows[0];
    if (!workflow) throw new Error('Workflow not found.');

    const candRes = await pool.query(`SELECT * FROM candidates WHERE id = $1`, [workflow.candidate_id]);
    const jobRes = await pool.query(`SELECT * FROM jobs WHERE id = $1`, [workflow.job_id]);
    const candidate = candRes.rows[0];
    const job = jobRes.rows[0];

    if (!candidate || !job) {
      throw new Error('Candidate or Job associated with workflow not found.');
    }

    const { workflow: nodeSequence } = specLoader.loadWorkflowSpec();
    let startIndex = nodeSequence.indexOf(workflow.current_state);
    if (startIndex === -1) startIndex = 0;

    workflow.status = 'running';
    await saveWorkflow(workflow);

    try {
      for (let i = startIndex; i < nodeSequence.length; i++) {
        const node = nodeSequence[i];
        workflow.current_state = node;
        await saveWorkflow(workflow);

        broadcast('workflow:state_change', {
          workflowId: String(workflow.id),
          candidateId: String(candidate.id),
          currentState: node,
          status: workflow.status
        });

        if (node === 'resume_parser') {
          // Load PDF buffer from disk
          const resumePath = path.resolve(__dirname, '..', '..', candidate.resume_url.replace(/^\//, ''));
          if (!fs.existsSync(resumePath)) {
            throw new Error(`Resume PDF file not found on disk at: ${resumePath}`);
          }
          const pdfBuffer = fs.readFileSync(resumePath);

          const result = await this.runWithRetry(
            'resume_parser',
            async () => await ResumeParserAgent.parse(pdfBuffer),
            { resumePath },
            workflow.id
          );

          // Update candidate parsed data
          candidate.parsed_resume_json = result.data;
          await saveCandidate(candidate);

          console.log('\n======================================================');
          console.log('📄 [Agent 1: Resume Parser] COMPLETED WORK');
          console.log('------------------------------------------------------');
          console.log(`👤 Name       : ${result.data?.name || 'N/A'}`);
          console.log(`📧 Email      : ${result.data?.email || 'N/A'}`);
          console.log(`📞 Phone      : ${result.data?.phone || 'N/A'}`);
          console.log(`💼 Experience : ${result.data?.experience || 0} years`);
          console.log(`🛠️ Skills     : ${JSON.stringify(result.data?.skills || [])}`);
          console.log(`🎓 Education  : ${result.data?.education || 'N/A'}`);
          console.log('======================================================\n');
        }

        else if (node === 'embedding_agent') {
          // Serialize parsed resume and raw text into rich semantic text for RAG indexing
          const parsed = candidate.parsed_resume_json || {};
          const candidateText = [
            `Candidate Name: ${candidate.name || parsed.name || ''}`,
            `Education: ${parsed.education || 'N/A'}`,
            `Experience: ${parsed.experience || 0} years`,
            `Skills: ${(parsed.skills || []).join(', ')}`,
            `Projects: ${(parsed.projects || []).join('. ')}`,
            `Summary: ${parsed.summary || ''}`
          ].join('\n');

          const result = await this.runWithRetry(
            'embedding_agent',
            async () => {
              return await EmbeddingAgent.indexFullDocument('resumes', candidate.id.toString(), candidateText, {
                candidateId: candidate.id.toString(),
                jobId: job.id.toString(),
                candidateName: candidate.name,
                email: candidate.email
              });
            },
            { candidateId: candidate.id },
            workflow.id
          );

          console.log('\n======================================================');
          console.log('🧠 [Agent 2: Embedding & RAG Indexing Agent] COMPLETED WORK');
          console.log('------------------------------------------------------');
          console.log(`📦 Collection     : 'resumes' in Qdrant Vector Cloud`);
          console.log(`📑 Indexed Chunks : ${result.indexedChunks || 1}`);
          console.log(`📐 Embedding Dim  : 384 dimensions (BAAI/bge-small-en-v1.5)`);
          console.log(`💾 Stored For     : Candidate ID ${candidate.id}`);
          console.log('======================================================\n');
        }

        else if (node === 'matching_agent') {
          const result = await this.runWithRetry(
            'matching_agent',
            async () => await MatchingAgent.evaluate(candidate.parsed_resume_json, job),
            { candidateId: candidate.id, jobId: job.id },
            workflow.id
          );

          candidate.match_score = result.data.match_score;
          candidate.matched_skills = result.data.matched_required_skills;
          candidate.missing_skills = result.data.missing_skills;

          // MCP GITHUB CODE SCORING (Independent Empirical Verification)
          const githubHandle = candidate.github_url || candidate.github_username;
          if (githubHandle) {
            try {
              console.log(`🐙 [Workflow ${workflow.id}] Triggering GitHub MCP Tool for candidate '${candidate.name}' (Target: ${githubHandle})...`);
              const githubAnalysis = await githubMcpConnector.analyzeDeveloperProfile(
                githubHandle,
                job.required_skills || [],
                job.preferred_skills || []
              );

              if (githubAnalysis && githubAnalysis.coding_score !== null) {
                candidate.coding_score = githubAnalysis.coding_score;
                candidate.github_username = githubAnalysis.username || candidate.github_username || githubHandle;
                candidate.github_metrics = githubAnalysis;
                console.log(`💻 [Workflow ${workflow.id}] GitHub MCP Evaluation Complete: Coding Score = ${candidate.coding_score}%`);
              }
            } catch (ghErr) {
              console.warn(`⚠️ [Workflow ${workflow.id}] GitHub MCP Evaluation non-fatal error:`, ghErr.message);
            }
          }

          // MCP LEETCODE DSA SCORING (Algorithmic & Problem Solving Verification)
          const leetcodeHandle = candidate.leetcode_url || candidate.leetcode_username;
          if (leetcodeHandle) {
            try {
              console.log(`⚡ [Workflow ${workflow.id}] Triggering LeetCode MCP Tool for candidate '${candidate.name}' (Target: ${leetcodeHandle})...`);
              const leetcodeAnalysis = await leetcodeMcpConnector.evaluateCandidate(leetcodeHandle, job);

              if (leetcodeAnalysis && leetcodeAnalysis.dsa_score !== null) {
                candidate.dsa_score = leetcodeAnalysis.dsa_score;
                candidate.leetcode_username = leetcodeAnalysis.username || candidate.leetcode_username || leetcodeHandle;
                candidate.leetcode_metrics = leetcodeAnalysis.metrics;
                console.log(`⚡ [Workflow ${workflow.id}] LeetCode MCP Evaluation Complete: DSA Score = ${candidate.dsa_score}%`);
              }
            } catch (lcErr) {
              console.warn(`⚠️ [Workflow ${workflow.id}] LeetCode MCP Evaluation non-fatal error:`, lcErr.message);
            }
          }

          await saveCandidate(candidate);

          console.log('\n======================================================');
          console.log('🎯 [Agent 3: Matching Agent, GitHub MCP & LeetCode MCP] COMPLETED WORK');
          console.log('------------------------------------------------------');
          console.log(`🎯 Match Score    : ${result.data.match_score}% (RAG Resume Alignment)`);
          if (candidate.coding_score !== null && candidate.coding_score !== undefined) {
            console.log(`💻 Coding Score   : ${candidate.coding_score}% (Empirical GitHub Verification)`);
          }
          if (candidate.dsa_score !== null && candidate.dsa_score !== undefined) {
            console.log(`⚡ DSA Score      : ${candidate.dsa_score}% (LeetCode MCP Verification)`);
          }
          console.log(`✅ Matched Skills : ${JSON.stringify(result.data.matched_required_skills || [])}`);
          console.log(`❌ Missing Skills : ${JSON.stringify(result.data.missing_skills || [])}`);
          console.log(`💡 Recommendation : ${result.data.recommendation || 'N/A'}`);
          console.log('======================================================\n');
        }

        else if (node === 'shortlisting_agent') {
          const result = await this.runWithRetry(
            'shortlisting_agent',
            async () => ShortlistingAgent.evaluate(candidate.match_score),
            { matchScore: candidate.match_score },
            workflow.id
          );

          candidate.status = result.data.status;
          await saveCandidate(candidate);

          console.log('\n======================================================');
          console.log('⚖️ [Agent 4: Shortlisting Agent] COMPLETED WORK');
          console.log('------------------------------------------------------');
          console.log(`📊 Score Evaluated: ${candidate.match_score}%`);
          console.log(`🏁 Final Decision : ${result.data.status.toUpperCase()}`);
          console.log(`📋 Action Taken   : Candidate marked as '${result.data.status}'`);
          console.log('======================================================\n');
        }

        else if (node === 'human_approval') {
          // Check Auto-Approval Condition: If enabled & candidate score >= threshold
          const threshold = globalWorkflowConfig.autoApprovalThreshold || 80;
          const candidateScore = candidate.match_score ?? 0;
          const shouldAutoApprove = globalWorkflowConfig.autoApprovalEnabled && candidateScore >= threshold;

          if (shouldAutoApprove) {
            console.log('\n======================================================');
            console.log('⚡ [AUTO-APPROVAL TRIGGERED] THRESHOLD MET');
            console.log('------------------------------------------------------');
            console.log(`👤 Candidate : ${candidate.name || 'Candidate'}`);
            console.log(`📈 Score     : ${candidateScore}% (Threshold: >= ${threshold}%)`);
            console.log(`🤖 Action    : Auto-approved by system rule. Skipping manual pause...`);
            console.log('======================================================\n');

            // Log auto-approval action
            await createWorkflowLog({
              workflow_id: workflow.id,
              agent_name: 'human_approval',
              input: { autoApproved: true, score: candidateScore, threshold },
              output: { success: true, decision: 'approve', mode: 'auto' },
              status: 'success'
            });

            candidate.status = 'shortlist';
            await saveCandidate(candidate);

            broadcast('workflow:auto_approved', {
              workflowId: String(workflow.id),
              candidateId: String(candidate.id),
              score: candidateScore,
              threshold
            });

            // Continue directly without pausing
            continue;
          }

          // PAUSE WORKFLOW: interrupt execution to wait for recruiter approval
          console.log('\n======================================================');
          console.log('⏸️ [HUMAN-IN-THE-LOOP CHECKPOINT] WORKFLOW PAUSED');
          console.log('------------------------------------------------------');
          console.log(`👤 Candidate : ${candidate.name || 'Candidate'}`);
          console.log(`💼 Job Title : ${job.title}`);
          console.log(`📈 Score     : ${candidate.match_score}%`);
          console.log(`⏳ Action    : Waiting for recruiter manual decision on Dashboard...`);
          console.log('======================================================\n');
          workflow.status = 'paused_approval';
          await saveWorkflow(workflow);

          // Broadcast human approval checkpoint to all connected WebSocket clients
          broadcast('workflow:paused_approval', {
            workflowId: String(workflow.id),
            candidateId: String(candidate.id),
            currentState: 'human_approval',
            status: 'paused_approval'
          });

          return workflow;
        }

        else if (node === 'interview_agent') {
          // Requires candidate matches
          const matchResults = {
            missing_skills: candidate.missing_skills || []
          };
          const result = await this.runWithRetry(
            'interview_agent',
            async () => await InterviewAgent.generateAssessment(candidate.parsed_resume_json, matchResults, job.title),
            { candidateId: candidate.id },
            workflow.id
          );

          // Save interview assessment to candidate metadata or field
          candidate.interview_rubric = result.data.assessment;
          await saveCandidate(candidate);

          console.log('\n======================================================');
          console.log('🎤 [Agent 5: Interview Agent] COMPLETED WORK');
          console.log('------------------------------------------------------');
          console.log(`💼 Role Assessed: ${job.title}`);
          console.log(`📝 Questions & Rubric Generated:`);
          console.log(result.data.assessment ? result.data.assessment.substring(0, 300) + '...' : 'Generated');
          console.log('======================================================\n');
        }

        else if (node === 'email_agent') {
          const emailVars = {
            candidate_name: candidate.name,
            job_title: job.title
          };
          const templateType = candidate.status === 'shortlist' ? 'interview' : 'rejection';
          
          const result = await this.runWithRetry(
            'email_agent',
            async () => {
              const formatted = EmailAgent.formatEmail(templateType, emailVars);
              await EmailAgent.send(candidate.email, formatted.data.subject, formatted.data.body);
              return { success: true, templateType, subject: formatted.data.subject };
            },
            { candidateEmail: candidate.email },
            workflow.id
          );

          console.log('\n======================================================');
          console.log('📧 [Agent 6: Email Agent] COMPLETED WORK');
          console.log('------------------------------------------------------');
          console.log(`📨 Recipient : ${candidate.email}`);
          console.log(`📑 Template  : '${templateType}'`);
          console.log(`📬 Subject   : ${result.subject || 'Status update'}`);
          console.log(`🚀 Delivered : Successfully dispatched via Resend`);
          console.log('======================================================\n');
        }
      }

      // Mark workflow as completed successfully
      workflow.status = 'success';
      await saveWorkflow(workflow);
      broadcast('workflow:completed', {
        workflowId: String(workflow.id),
        candidateId: String(candidate.id),
        status: 'success'
      });
      console.log('\n🎉 ======================================================');
      console.log(`🎉 [Workflow ${workflow.id}] ENTIRE MULTI-AGENT PIPELINE FINISHED`);
      console.log('🎉 ======================================================\n');
      return workflow;
    } catch (error) {
      console.error(`[Workflow ${workflow.id}] Execution failed:`, error.message);
      workflow.status = 'failed';
      await saveWorkflow(workflow);
      broadcast('workflow:failed', {
        workflowId: String(workflow.id),
        candidateId: String(candidate.id),
        status: 'failed',
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Resumes the workflow after human approval decision.
   */
  static async resume(workflowId, decision) {
    const wfRes = await pool.query(`SELECT * FROM workflows WHERE id = $1`, [workflowId]);
    const workflow = wfRes.rows[0];
    if (!workflow) throw new Error('Workflow not found.');
    if (workflow.status !== 'paused_approval') {
      throw new Error(`Cannot resume workflow in status '${workflow.status}'`);
    }

    const candRes = await pool.query(`SELECT * FROM candidates WHERE id = $1`, [workflow.candidate_id]);
    const candidate = candRes.rows[0];
    if (!candidate) throw new Error('Candidate not found.');

    console.log('\n======================================================');
    console.log(`✅ [HUMAN DECISION RECEIVED] RECRUITER ${decision.toUpperCase()}`);
    console.log('------------------------------------------------------');
    console.log(`👤 Candidate : ${candidate.name}`);
    console.log(`⚖️ Decision  : ${decision.toUpperCase()}`);
    console.log(`🚀 Next Step : ${decision === 'reject' ? 'Dispatching Rejection Email...' : 'Triggering Interview & Email Agents...'}`);
    console.log('======================================================\n');
    
    // Log human approval action
    await createWorkflowLog({
      workflow_id: workflow.id,
      agent_name: 'human_approval',
      input: { decision },
      output: { success: true },
      status: 'success'
    });

    if (decision === 'reject') {
      candidate.status = 'reject';
      await saveCandidate(candidate);
      
      // Explicitly log that interview_agent is skipped due to human rejection
      await createWorkflowLog({
        workflow_id: workflow.id,
        agent_name: 'interview_agent',
        input: { reason: 'Candidate rejected during human review stage' },
        output: { skipped: true, note: 'Assessment bypassed for rejected candidate' },
        status: 'skipped'
      });

      console.log('⏭️ [InterviewAgent] SKIPPED: Candidate rejected at human approval stage.');
      
      // If rejected, skip straight to email_agent to notify rejection
      workflow.current_state = 'email_agent';
      await saveWorkflow(workflow);
    } else {
      candidate.status = 'shortlist';
      await saveCandidate(candidate);

      // Proceed to next node in sequence
      const { workflow: nodeSequence } = specLoader.loadWorkflowSpec();
      const currentIdx = nodeSequence.indexOf('human_approval');
      workflow.current_state = nodeSequence[currentIdx + 1] || 'email_agent';
      await saveWorkflow(workflow);
    }

    // Trigger execution loop
    return await this.execute(workflow.id);
  }

  /**
   * Re-triggers an entire workflow from the beginning for a given candidate.
   * Cleans up prior logs or resets candidate fields to ensure fresh screening.
   */
  static async retrigger(candidateId) {
    const candRes = await pool.query(`SELECT * FROM candidates WHERE id = $1`, [candidateId]);
    const candidate = candRes.rows[0];
    if (!candidate) throw new Error('Candidate not found.');

    const wfRes = await pool.query(`SELECT * FROM workflows WHERE candidate_id = $1`, [candidate.id]);
    let workflow = wfRes.rows[0];
    if (!workflow) {
      const insRes = await pool.query(
        `INSERT INTO workflows (candidate_id, job_id, current_step, current_state, status)
         VALUES ($1, $2, 'resume_parser', 'resume_parser', 'running')
         RETURNING *`,
        [candidate.id, candidate.job_id]
      );
      workflow = insRes.rows[0];
    } else {
      // Clear past logs for clean fresh run
      await pool.query(`DELETE FROM workflow_logs WHERE workflow_id = $1`, [workflow.id]);
      workflow.current_state = 'resume_parser';
      workflow.status = 'running';
      await saveWorkflow(workflow);
    }

    // Reset candidate transient evaluation metrics
    candidate.status = 'pending';
    candidate.interview_rubric = '';
    await saveCandidate(candidate);

    console.log(`\n🔄 [Workflow ${workflow.id}] Pipeline Re-trigger Requested for ${candidate.name}`);
    broadcast('workflow:retrigger', {
      workflowId: String(workflow.id),
      candidateId: String(candidate.id),
      status: 'running'
    });

    // Execute asynchronously
    this.execute(workflow.id).catch(err => {
      console.error(`Background retrigger error for candidate ${candidate.id}:`, err.message);
    });

    return workflow;
  }
}

module.exports = HiringWorkflowEngine;
