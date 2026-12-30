# Annwn's server (README.md): Node alone, nothing installed
FROM node:26-slim
WORKDIR /srv
COPY annwn.ts onefile.ts release.ts together.ts zip.ts ./
ENV ANNWN_MAPS=/maps ANNWN_DATA=/data ANNWN_GAME=/game ANNWN_WEB=/web PORT=8080
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD ["node", "-e", "fetch('http://127.0.0.1:8080/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["node", "annwn.ts"]
