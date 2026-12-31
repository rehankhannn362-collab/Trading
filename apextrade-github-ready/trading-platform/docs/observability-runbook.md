# ApexTrade observability runbook

This runbook describes a minimum operational monitoring setup for the simulated ApexTrade application. It is not a substitute for a security incident plan or a regulated financial-service control framework.

## Monitoring architecture

- Scrape the backend's Prometheus-compatible `/metrics` endpoint from a private monitoring network.
- Authenticate scrapes with the backend-only `METRICS_TOKEN` bearer token.
- Collect structured JSON logs from stdout and stderr using the host's log collector.
- Keep monitoring storage, dashboards and alert delivery outside the ApexTrade process. The application's metrics are in-memory and reset on restart.
- Keep `/health/live`, `/health/ready` and `/metrics` off the public internet where practical. Do not put the metrics token in a URL, frontend variable or log.

## Initial alert recommendations

Treat these as starting thresholds for a low-volume demo deployment. Establish a baseline under representative traffic and tune them before relying on paging.

| Signal | Initial condition | Suggested response |
| --- | --- | --- |
| Readiness | `/health/ready` returns non-200 for 2 consecutive checks | Check process logs and SQLite availability; remove the instance from traffic until ready. |
| Server availability | No successful scrape or health check for 2 minutes | Check host, process supervisor, reverse proxy and network. |
| HTTP 5xx ratio | More than 5% of requests over 5 minutes, with at least 20 requests | Inspect structured error events by request ID and route; roll back a recent release if correlated. |
| HTTP latency | p95 request duration exceeds 1 second for 5 minutes | Identify slow routes and database contention; compare with baseline. |
| Memory | Resident memory grows continuously or exceeds the host's safe budget | Inspect process restarts, workload changes and possible leaks; size alerts to the host. |
| Restart frequency | More than 3 unexpected restarts in 15 minutes | Inspect shutdown/crash logs and host resource pressure. |

Do not alert on a single failed request. Use a minimum request volume for ratio alerts to avoid noisy notifications on an idle demo.

## Incident investigation

1. Record the UTC time window, deployment version and affected route.
2. Check liveness and readiness from the private monitoring network.
3. Inspect structured logs for `http_request_failed`, `server_shutdown_started`, `server_shutdown_completed`, and `server_started`.
4. Use the response's `requestId` to correlate a client report with the corresponding request log.
5. Check request totals and duration histograms for the affected route and compare them with the established baseline.
6. If the database is not ready, stop traffic and follow the database recovery runbook. Never copy or restore the live SQLite file casually while the service is running.
7. Record the cause, mitigation, data impact (if any), and follow-up actions.

## Error tracking integration

The current application emits structured error events to stderr through its centralized error handler. This provides a provider-neutral integration point for a host log collector or an error-monitoring agent. Configure the collector to parse JSON and retain the event name, timestamp, request ID, route, status code and error name.

Before enabling a third-party error tracker, choose a provider and review its data processing terms, region, retention, access controls and SDK behavior. Do not forward request bodies, authorization headers, cookies, session tokens, passwords, raw account data or full query strings. Keep user-identifying data out of tags and issue titles. If an SDK is added later, initialize it before application modules and test that sensitive values are scrubbed before transmission.

## Operational limitations

- Metrics are process-local and are lost on restart; use an external scraper for history.
- There is no built-in alert dispatcher, dashboard, distributed tracing or third-party exception aggregation yet.
- Request metrics intentionally use route templates rather than concrete path values to limit label cardinality and avoid exposing identifiers.
- Logs are not a durable financial audit trail. Define separate protected audit retention before any real-world financial use.
- This platform remains a simulated trading demo, not a broker or real-money trading service.
