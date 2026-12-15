export interface Env {
  DB: D1Database;
  ATTACHMENTS: R2Bucket;
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  APP_ORIGIN: string;
  ALLOWED_ORIGINS: string;
  GITHUB_APP_ID: string;
  GITHUB_APP_INSTALLATION_ID: string;
  GITHUB_APP_PRIVATE_KEY: string;
  GITHUB_OAUTH_CLIENT_ID: string;
  GITHUB_OAUTH_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  TURNSTILE_SECRET?: string;
  EMAIL_API_URL?: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
}
