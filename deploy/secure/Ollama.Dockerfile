FROM golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e AS build
WORKDIR /src
ADD https://codeload.github.com/ollama/ollama/tar.gz/02480ca2a47153e1f9c31cbe1e05536da97ce1ba /tmp/source.tar.gz
RUN echo 'b9f5996f04445bee1509f6c08e827142d9e334dc9061b3642fd6c7705d71f5fa  /tmp/source.tar.gz' | sha256sum -c - && tar -xzf /tmp/source.tar.gz --strip-components=1
COPY deploy/secure/ollama.go.mod ./go.mod
COPY deploy/secure/ollama.go.sum ./go.sum
RUN CGO_ENABLED=1 go build -mod=readonly -trimpath -buildmode=pie -ldflags='-X github.com/ollama/ollama/version.Version=0.40.15' -o /ollama .
FROM ollama/ollama:0.40.26@sha256:668c3d617fb5909328accbb74eb435e2fde5573a6b8227636c6d90fa0abf52b5 AS upstream
FROM cgr.dev/chainguard/wolfi-base@sha256:0832f44406b8c9adac5783a829e2cae1daa7a7f32f56e61135f13151995385fc
RUN apk upgrade --available --no-cache \
    && apk add --no-cache libstdc++=16.2.0-r2 libgomp=16.2.0-r2 libopenblas-0=0.3.34-r2 vulkan-loader-libs=1.4.368-r0
# Preserve the complete upstream native backend tree, including CUDA/JIT headers.
COPY --from=upstream /usr/lib/ollama /usr/lib/ollama
COPY --from=build --chmod=0755 /ollama /usr/bin/ollama
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ENV LD_LIBRARY_PATH=/usr/local/nvidia/lib:/usr/local/nvidia/lib64
ENV NVIDIA_DRIVER_CAPABILITIES=compute,utility
ENV NVIDIA_VISIBLE_DEVICES=all
ENV OLLAMA_HOST=0.0.0.0:11434
EXPOSE 11434
ENTRYPOINT ["/bin/ollama"]
CMD ["serve"]
