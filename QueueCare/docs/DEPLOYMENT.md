# Render deployment notes

## Configuration prepared

`render.yaml` describes one web service that serves the React staff website and FastAPI API, plus managed PostgreSQL and Redis in Render's Singapore region. It reads the Render-managed database and cache URLs from the services and generates the staff token.

The Render Blueprint lives at `QueueCare/render.yaml` because the workspace repository contains both `QueueCare/` and `QueueCareMobile/`. During Blueprint setup, select that file. Render Blueprint paths are configurable when creating the Blueprint.

## Estimated cost

The smallest always-on configuration in the manifest is approximately **US $23.30 per month** before additional database storage, traffic, build usage, or taxes:

- Web service: about $7/month.
- PostgreSQL compute: about $6/month.
- Redis-compatible Key Value: about $10/month.
- PostgreSQL storage: about $0.30/GB/month, starting with the database's included storage amount.

These are current public list prices and can change. Check the Render dashboard estimate before creating the services. The [Render pricing page](https://render.com/pricing) lists service compute and storage costs.

## Why the manifest uses paid plans

Render describes free instances as suitable for previews and hobby projects, not production. Free web services can spin down after inactivity. Free PostgreSQL expires after 30 days and has no backups. Free Key Value data is not persistent. See [Render's free service limitations](https://render.com/docs/free).

Creating the paid Blueprint starts recurring charges. I have prepared the configuration but have not created the Render resources. Deployment can continue after a monthly budget is approved.

## Deployment steps after budget approval

1. Push this workspace to the private GitHub repository requested by the project owner.
2. Connect the private repository to Render and select `QueueCare/render.yaml` as the Blueprint file.
3. Review the service region, plan, storage, and monthly estimate in Render.
4. Create the Blueprint services and wait for the `/health/ready` check to pass.
5. Save the generated staff token in the owner-approved password manager and connect the staff dashboard.
6. Set `EXPO_PUBLIC_API_URL` in `QueueCareMobile/.env` to the deployed HTTPS origin plus `/api` for Expo preview.
7. Verify patient check-in, staff status changes, private ticket lookup, and a database restore procedure before any clinic pilot.

The first mobile delivery is an Expo Go preview. App Store or Play Store publishing needs the owner's developer accounts and a separate release review.
