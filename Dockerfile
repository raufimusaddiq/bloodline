FROM gcr.io/distroless/base-nossl-debian12
WORKDIR /app
COPY dist/ /app/
USER 10001
EXPOSE 8080
ENTRYPOINT ["/app/server"]
CMD ["/app"]
