# syntax=docker/dockerfile:1
FROM golang:1.24-alpine AS builder
WORKDIR /src

COPY services/api/go.mod services/api/go.sum* ./
RUN go mod download

COPY services/api/ ./
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o /out/nearstarter-api ./cmd/server

FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app

COPY --from=builder /out/nearstarter-api /app/nearstarter-api
COPY infra/d1/migrations/0001_init.sql /app/migrations/0001_init.sql
COPY data/near-projects.json /app/data/near-projects.json

ENV PORT=8080
ENV DB_PATH=/app/data/nearstarter.db
ENV SCHEMA_PATH=/app/migrations/0001_init.sql
ENV SEED_PATH=/app/data/near-projects.json

EXPOSE 8080
CMD ["/app/nearstarter-api"]
