# Installed and reviewed by the host administrator, never supplied by the release.
FROM localhost/research-projects-api:baseline
RUN python -c "import shutil; shutil.rmtree('/app/backend/app')"
COPY app /app/backend/app
