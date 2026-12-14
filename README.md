# ticgiting

A ticketing service desk that runs on Cloudflare Pages. Every submitted ticket becomes exactly one GitHub Issue. The specs are in [`specs/001-ticgit-service-desk`](specs/001-ticgit-service-desk/).

## Setup

1. Create a **GitHub App** with the Issues read/write permission and install it on this repository only. Enable "Request user authorization (OAuth)" on the same app and use its client ID and secret for staff sign-in. Its user tokens can see the repository without asking for the broad `repo` scope.
2. Create the database with `wrangler d1 create ticgiting`, put the returned ID in `wrangler.toml`, then run `just migrate`.
3. Create the bucket with `wrangler r2 bucket create ticgiting-attachments`, then run `just cleanup-attachments false` to add the lifecycle rules.
4. Set the secrets listed in `wrangler.toml` with `wrangler pages secret put`.
5. Run `just doctor` to check the setup, then `just deploy-preview`.

For local development, run `just dev`. Turnstile and email are skipped when their secrets are unset.
