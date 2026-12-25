-- D1 batches roll back on errors, but not on a zero-row conditional UPDATE.
-- Reject stale confirmations even when two clients read 'pending' together.
CREATE TRIGGER IF NOT EXISTS guard_proposal_resolution
BEFORE UPDATE OF status ON topic_proposals
WHEN OLD.status <> 'pending'
BEGIN
  SELECT RAISE(ABORT, 'Proposal is already resolved');
END;

-- Two different proposals can also prepare the same next version concurrently.
CREATE TRIGGER IF NOT EXISTS guard_topic_spec_version
BEFORE UPDATE OF current_spec_version ON topics
WHEN NEW.current_spec_version <> OLD.current_spec_version + 1
BEGIN
  SELECT RAISE(ABORT, 'Topic version has changed; reload and retry');
END;
