# Audit log retention

The API retains audit records for 365 days by default. Configure `AUDIT_LOG_RETENTION_DAYS` to an integer from 30 through 3650 to match the service's documented retention policy and applicable obligations.

## Runtime behavior

- Cleanup is scheduled once shortly after startup and then every six hours.
- Expired records are deleted in batches of at most 1,000 rows; a run stops after 100 batches to bound database load.
- Cleanup only removes records whose `createdAt` is older than the configured cutoff.
- A failed cleanup is logged and retried on the next scheduled run; it does not prevent the API from serving requests.
- The service prevents overlapping cleanup runs within one API process. Multiple replicas may race safely because deletion is restricted to selected record IDs.
- The audit query remains owner-scoped and returns only the most recent 100 records for the signed-in account.

## Operations

1. Set `AUDIT_LOG_RETENTION_DAYS=365` (or an approved value) in the deployment environment.
2. Keep database backups and audit retention policies aligned; deleting expired rows does not delete external backups.
3. Monitor API logs for `Audit retention cleanup failed` and repeated cleanup counts.
4. Do not place secrets, passwords, access tokens, or full payment payloads in audit metadata.

Retention changes should be reviewed against contractual, privacy, and legal requirements before production rollout.
