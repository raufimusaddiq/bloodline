# The server needs a C library as new as the machine that built it. This stage copies
# Ubuntu's, and ldd stops the build if that one is too old.
FROM ubuntu:26.04 AS libs
COPY dist/server /app/server
RUN ldd /app/server && mkdir -p /libs/lib64 /libs/lib/x86_64-linux-gnu \
    && cp -L /lib64/ld-linux-x86-64.so.2 /libs/lib64/ \
    && cp -L $(ldd /app/server | awk '/=> \//{print $3}') /libs/lib/x86_64-linux-gnu/

FROM scratch
COPY --from=libs /libs/ /
WORKDIR /app
COPY dist/ /app/
USER 10001
EXPOSE 8080
ENTRYPOINT ["/app/server"]
CMD ["/app"]