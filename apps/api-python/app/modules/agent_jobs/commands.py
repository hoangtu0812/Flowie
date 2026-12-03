from __future__ import annotations

from sqlalchemy import text

CREATE_INSERT_AGENT_JOBS = text("""INSERT INTO agent_jobs
        (id,workspace_id,issue_id,user_id,requested_by_id,repository_id,kind,pr_url,request,status,open_slot,created_at,updated_at)
        VALUES (:id,:workspace,:issue,:user,:requester,:repository,:kind,:pr,:request,'QUEUED',1,:now,:now) RETURNING *""")


CANCEL_UPDATE_AGENT_JOBS = text("""UPDATE agent_jobs SET status='CANCELED',open_slot=NULL,busy_slot=NULL,
        lease_expires_at=NULL,finished_at=:now,updated_at=:now WHERE id=:id""")


# An expired lease puts the job back in the queue, or fails it after its last attempt.
# VI: Lease hết hạn đưa job về hàng đợi, hoặc đánh lỗi sau lần thử cuối.
EXPIRE_REQUEUE_AGENT_JOBS = text("""UPDATE agent_jobs SET status='QUEUED',machine_id=NULL,busy_slot=NULL,
        lease_expires_at=NULL,step=NULL,updated_at=:now WHERE id=:id""")


EXPIRE_FAIL_AGENT_JOBS = text("""UPDATE agent_jobs SET status='FAILED',machine_id=NULL,busy_slot=NULL,open_slot=NULL,
        lease_expires_at=NULL,error=:error,finished_at=:now,updated_at=:now WHERE id=:id""")


RENEW_UPDATE_AGENT_JOBS = text("""UPDATE agent_jobs SET lease_expires_at=:lease,updated_at=:now
        WHERE machine_id=:machine AND id = ANY(:ids) AND status IN ('LEASED','RUNNING') RETURNING id""")


CLAIM_UPDATE_AGENT_JOBS = text("""UPDATE agent_jobs SET status='LEASED',machine_id=:machine,busy_slot=1,
        user_id=:user,attempt=attempt+1,lease_expires_at=:lease,updated_at=:now
        WHERE id=:id AND status='QUEUED' RETURNING attempt""")


PROGRESS_UPDATE_AGENT_JOBS = text("""UPDATE agent_jobs SET status='RUNNING',step=:step,lease_expires_at=:lease,updated_at=:now
        WHERE id=:id""")


SUCCEED_UPDATE_AGENT_JOBS = text("""UPDATE agent_jobs SET status='SUCCEEDED',step=NULL,pr_url=:pr,open_slot=NULL,busy_slot=NULL,
        lease_expires_at=NULL,finished_at=:now,updated_at=:now WHERE id=:id""")


FAIL_UPDATE_AGENT_JOBS = text("""UPDATE agent_jobs SET status='FAILED',error=:error,log=:log,open_slot=NULL,busy_slot=NULL,
        lease_expires_at=NULL,finished_at=:now,updated_at=:now WHERE id=:id""")
