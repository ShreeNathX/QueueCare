# Current Render deployment

## What is configured

`render.yaml` defines the QueueCare website and API, Render PostgreSQL, and Render Key Value in Singapore. All three services use the free plan. The mobile app can point to this API with `EXPO_PUBLIC_API_URL=<render-origin>/api`.

The private repository is [ShreeNathX/queuecare](https://github.com/ShreeNathX/queuecare). Its Blueprint file is `QueueCare/render.yaml`.

## Free plan limits

This deployment is for evaluation and must use synthetic records only:

- Free web services sleep after 15 minutes without requests. The first visit after sleep can take about a minute to wake up.
- Free PostgreSQL is limited to 1 GB, has no backups, and expires 30 days after creation. After expiry, it is inaccessible unless upgraded. Render deletes it after a 14-day grace period.
- Free Key Value is in-memory only. Restarts clear rate-limit data.
- Free service usage and bandwidth have platform limits. Check the Render dashboard for current included amounts.
- Render states that free services are not suitable for production applications.

Render documents the current [free service limits](https://render.com/docs/free) and [Blueprint settings](https://render.com/docs/blueprint-spec). Free PostgreSQL expiration means queue history is temporary. Use only synthetic visitor records on this deployment.

## Deploy steps

1. In Render, create a Blueprint from the private GitHub repository.
2. Set the Blueprint path to `QueueCare/render.yaml`.
3. Review the plan for every resource and confirm each says Free before applying the Blueprint.
4. Wait for `/health/ready` to pass on the web service.
5. Set `EXPO_PUBLIC_API_URL` in `QueueCareMobile/.env` to the web service's HTTPS origin followed by `/api`.
6. Start the patient app and use synthetic names and queue entries only.

The generated staff token is private environment configuration. Save it safely and do not commit it.

## Real clinic use

The hosted free deployment is not a production clinic system. Real clinic use needs durable backups, a database retention plan, monitoring, individual staff accounts, role checks, audit history, privacy and security review, and a measured capacity plan. Those requirements cannot be met by the current free hosting plan. Do not upgrade any service without first checking its price and setting a budget.

The current project has not been load-tested or reviewed for clinical, privacy, or security compliance.
