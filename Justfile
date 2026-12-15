# ticgiting service desk — operator recipes. Run `just` to list.
set dotenv-load

env := "preview"
bucket := "ticgiting-attachments"
retention_days := "180"

default:
    @just --list

# Install dependencies
install:
    npm ci

# Local dev server (Pages + Function + local D1/R2)
dev: migrate-local
    npx wrangler pages dev public --d1 DB --r2 ATTACHMENTS

# Typecheck and unit tests
check:
    npm run typecheck
    npm test

# Static build (no bundler needed; Pages builds functions/)
build: check
    @echo "public/ and functions/ are ready for Pages"

migrate-local:
    npx wrangler d1 migrations apply ticgiting --local

# Apply D1 migrations remotely
migrate:
    npx wrangler d1 migrations apply ticgiting --remote

deploy-preview: check
    npx wrangler pages deploy public --branch preview

# Production deploy (asks for confirmation)
deploy-prod: check
    @read -p "Deploy to PRODUCTION? type 'yes': " a && [ "$a" = "yes" ]
    npx wrangler pages deploy public --branch main

# Check bindings, vars and secrets are configured
doctor:
    @grep -q 'REPLACE_ME' wrangler.toml && echo "✗ set database_id in wrangler.toml" || echo "✓ D1 id set"
    @npx wrangler pages secret list 2>/dev/null | grep -E 'GITHUB_APP_ID|GITHUB_APP_PRIVATE_KEY|SESSION_SECRET|GITHUB_OAUTH_CLIENT_ID' || echo "✗ secrets missing"
    @npx wrangler r2 bucket lifecycle list {{bucket}} || echo "✗ R2 lifecycle not configured (run just attachments-lifecycle)"

# Hit /api/health on a deployed URL
health url:
    curl -fsS {{url}}/api/health

# Configure R2 lifecycle: orphan cleanup (pending/ after 1 day) and retention (att/ after N days)
attachments-lifecycle dry_run="true":
    @if [ "{{dry_run}}" = "true" ]; then echo "[dry-run] would add rules: pending/ → delete after 1 day; att/ + meta/ → delete after {{retention_days}} days"; else \
      npx wrangler r2 bucket lifecycle add {{bucket}} orphans pending/ --expire-days 1 && \
      npx wrangler r2 bucket lifecycle add {{bucket}} retention-att att/ --expire-days {{retention_days}} && \
      npx wrangler r2 bucket lifecycle add {{bucket}} retention-meta meta/ --expire-days {{retention_days}}; fi

# Alias required by the spec: attachment cleanup (dry-run by default)
cleanup-attachments dry_run="true":
    just attachments-lifecycle {{dry_run}}
