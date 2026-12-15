# Current Render deployment

## What is configured

`render.yaml` defines the QueueCare website and API, Render PostgreSQL, and Render Key Value in Singapore. All three services use the free plan. The patient check-in and ticket API routes can support a future separately built client; no patient-facing client is included here.

Use the buyer's GitHub repository or source checkout when creating a Blueprint. The Blueprint file is `QueueCare/render.yaml`; the original GitHub account is not included in a source-code transfer.

## Free plan limits

This deployment is for evaluation and must use synthetic records only:

- Free web services sleep after 15 minutes without requests. The first visit after sleep can take about a minute to wake up.
- Free PostgreSQL is limited to 1 GB, has no backups, and expires 30 days after creation. After expiry, it is inaccessible unless upgraded. Render deletes it after a 14-day grace period.
- Free Key Value is in-memory only. Restarts clear rate-limit data.
- Free service usage and bandwidth have platform limits. Check the Render dashboard for current included amounts.
- Render states that free services are not suitable for production applications.

Render documents the current [free service limits](https://render.com/docs/free) and [Blueprint settings](https://render.com/docs/blueprint-spec). Free PostgreSQL expiration means queue history is temporary. Use only synthetic visitor records on this deployment.

## Deploy steps

1. Create a Blueprint from the buyer's repository or source checkout.
2. Set the Blueprint path to `QueueCare/render.yaml`.
3. Replace the `https://your-domain.example` placeholder in `CORS_ORIGINS` with the buyer's actual HTTPS website origin.
4. Review the plan for every resource and confirm each says Free before applying the Blueprint.
5. Wait for `/health/ready` to pass on the web service.
6. Copy the generated `STAFF_API_TOKEN` from the web service’s private environment settings.
7. Open the deployed website, create the first administrator with that one-time key, then add individual staff accounts from the Staff access tab.
8. Use synthetic names and queue entries only.

The generated setup key is private environment configuration. Use it only for first-administrator setup, then store it safely and do not commit or share it. Normal sign-in uses each staff member’s own email and password.

## Real clinic use

The hosted free deployment is not a production clinic system. Real clinic use needs durable backups, a database retention plan, monitoring, audit history, privacy and security review, and a measured capacity plan. Those requirements cannot be met by the current free hosting plan. Do not upgrade any service without first checking its price and setting a budget.

The current project has not been load-tested or reviewed for clinical, privacy, or security compliance.
