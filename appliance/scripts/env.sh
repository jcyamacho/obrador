# Sourced by the s6 scripts. Each service gets only the variables it needs: the
# container environment holds secrets (the admin password, the git token) that
# the agent must never inherit.

DEPLOYER_ENV="PATH TZ APP_HOST AGENT_HOST PREVIEW_HOST SITE_NAME PREVIEW_IDLE_MINUTES DEPLOY_MODE AGENT_GATE RELEASES_KEEP DEPLOY_HEALTH_TIMEOUT TLS_MODE GIT_REMOTE_URL GIT_REMOTE_TOKEN AUTH_SECRET"

AUTH_ENV="PATH TZ APP_HOST AGENT_HOST PREVIEW_HOST SITE_NAME COOKIE_DOMAIN TRUSTED_PROXIES CLIENT_IP_HEADER ADMIN_EMAIL ADMIN_PASSWORD SMTP_URL MAIL_FROM GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET"

AGENT_ENV="PATH TZ ANTHROPIC_API_KEY CLAUDE_CODE_OAUTH_TOKEN"

MEDIA_ENV="PATH TZ APP_HOST PREVIEW_HOST MEDIA_MAX_FILE_MB MEDIA_USER_QUOTA_MB MEDIA_ADMIN_QUOTA_MB"

# Unsets every exported variable whose name is not in the arguments. Unsetting
# in the shell, instead of passing NAME=value to env(1), keeps the values out of
# /proc/<pid>/cmdline, which every user in the container can read.
keep_env() {
  keep_env_allowed=" $* "

  for keep_env_name in $(env | sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p'); do
    case "$keep_env_allowed" in
      *" $keep_env_name "*) ;;
      *) unset "$keep_env_name" ;;
    esac
  done

  unset keep_env_allowed keep_env_name
}
