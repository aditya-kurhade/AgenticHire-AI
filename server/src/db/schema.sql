CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password VARCHAR(255) NOT NULL,
  role VARCHAR(50) DEFAULT 'recruiter',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS jobs (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  department VARCHAR(255) DEFAULT 'Engineering',
  location VARCHAR(255) DEFAULT 'Remote',
  employment_type VARCHAR(100) DEFAULT 'Full-time',
  experience_level VARCHAR(100) DEFAULT 'Mid-Senior',
  required_skills JSONB DEFAULT '[]'::jsonb,
  description TEXT NOT NULL,
  status VARCHAR(50) DEFAULT 'open',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS candidates (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(100) DEFAULT '',
  job_id INTEGER REFERENCES jobs(id) ON DELETE CASCADE,
  resume_path TEXT DEFAULT '',
  github_url TEXT DEFAULT '',
  leetcode_url TEXT DEFAULT '',
  parsed_resume_json JSONB DEFAULT '{}'::jsonb,
  match_score INTEGER DEFAULT 0,
  coding_score INTEGER,
  leetcode_score INTEGER,
  matched_skills JSONB DEFAULT '[]'::jsonb,
  missing_skills JSONB DEFAULT '[]'::jsonb,
  ai_summary TEXT DEFAULT '',
  status VARCHAR(50) DEFAULT 'pending',
  github_metrics JSONB DEFAULT '{}'::jsonb,
  leetcode_metrics JSONB DEFAULT '{}'::jsonb,
  interview_questions JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS policies (
  id SERIAL PRIMARY KEY,
  document_id VARCHAR(255) UNIQUE NOT NULL,
  title VARCHAR(255) NOT NULL,
  text TEXT NOT NULL,
  category VARCHAR(100) DEFAULT 'general',
  job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
  indexed_chunks INTEGER DEFAULT 1,
  last_indexed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_by VARCHAR(255) DEFAULT 'recruiter',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS workflows (
  id SERIAL PRIMARY KEY,
  candidate_id INTEGER REFERENCES candidates(id) ON DELETE CASCADE,
  job_id INTEGER REFERENCES jobs(id) ON DELETE CASCADE,
  status VARCHAR(50) DEFAULT 'running',
  current_step VARCHAR(100) DEFAULT 'resume_parsing',
  requires_approval BOOLEAN DEFAULT FALSE,
  approval_status VARCHAR(50) DEFAULT 'pending',
  mcp_telemetry JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS workflow_logs (
  id SERIAL PRIMARY KEY,
  workflow_id INTEGER REFERENCES workflows(id) ON DELETE CASCADE,
  step VARCHAR(100) NOT NULL,
  status VARCHAR(50) DEFAULT 'info',
  message TEXT NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE jobs ADD COLUMN IF NOT EXISTS preferred_skills JSONB DEFAULT '[]'::jsonb;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS min_experience INTEGER DEFAULT 0;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS workflow_spec_id VARCHAR(255) DEFAULT 'default-hiring-workflow';

ALTER TABLE candidates ADD COLUMN IF NOT EXISTS github_username VARCHAR(255);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS leetcode_username VARCHAR(255);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS resume_url TEXT DEFAULT '';
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS current_state VARCHAR(100) DEFAULT 'resume_parser';

ALTER TABLE workflow_logs ADD COLUMN IF NOT EXISTS agent_name VARCHAR(100);
ALTER TABLE workflow_logs ADD COLUMN IF NOT EXISTS input JSONB;
ALTER TABLE workflow_logs ADD COLUMN IF NOT EXISTS output JSONB;
ALTER TABLE workflow_logs ADD COLUMN IF NOT EXISTS error TEXT;
ALTER TABLE workflow_logs ALTER COLUMN step DROP NOT NULL;
ALTER TABLE workflow_logs ALTER COLUMN message DROP NOT NULL;
