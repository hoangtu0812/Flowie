FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY packages/config/package.json packages/config/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/thinking-orbs/package.json packages/thinking-orbs/package.json
COPY packages/themes/package.json packages/themes/package.json
RUN pnpm install --frozen-lockfile

FROM dependencies AS build
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_BASE_PATH=
ARG UI_BUILD_REVISION=local
ARG FLOWIE_REVISION=local
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_BASE_PATH=$NEXT_PUBLIC_BASE_PATH
ENV NEXT_PUBLIC_BUILD_REVISION=$FLOWIE_REVISION
RUN printf '%s' "$UI_BUILD_REVISION" > /tmp/ui-build-revision
COPY apps/web apps/web
COPY packages/contracts packages/contracts
COPY packages/thinking-orbs packages/thinking-orbs
COPY packages/themes packages/themes
# next.config.ts reads the release version and date from here; without it the
# built image cannot tell anyone which release it is running.
COPY CHANGELOG.md ./CHANGELOG.md
RUN pnpm --filter @flowie/web build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
# `next start` reloads next.config.ts, so basePath must match the build value.
# Without the file the server falls back to basePath '' while the browser
# bundle keeps '/flowie', which sends logins to '/flowie/flowie'.
# VI: `next start` đọc lại next.config.ts, nên basePath phải khớp giá trị lúc build.
# Thiếu file này server dùng basePath '' trong khi bundle trình duyệt vẫn là
# '/flowie', khiến đăng nhập bị chuyển tới '/flowie/flowie'.
ARG NEXT_PUBLIC_BASE_PATH=
ENV NEXT_PUBLIC_BASE_PATH=$NEXT_PUBLIC_BASE_PATH
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/web/next.config.ts ./apps/web/next.config.ts
# Reloading it runs plain Node, which resolves neither `.ts` files nor this
# app's path aliases, so next.config.ts must import nothing local. A local
# import would exit immediately with MODULE_NOT_FOUND and the proxy in front of
# the container would answer 502, which no build or browser test catches
# because both run from a full checkout with a TypeScript toolchain.
# apps/web/tests/next-config-runtime.test.ts fails if one is added.
# VI: Nạp lại nó là Node thuần, vốn không phân giải tệp `.ts` lẫn path alias của
# app, nên next.config.ts không được import gì cục bộ. Một import như vậy sẽ
# thoát ngay với MODULE_NOT_FOUND và proxy đứng trước container trả về 502,
# điều mà cả build lẫn test trình duyệt đều không phát hiện vì cả hai chạy từ
# bản checkout đầy đủ có sẵn bộ công cụ TypeScript.
# apps/web/tests/next-config-runtime.test.ts sẽ fail nếu có ai thêm vào.
COPY --from=build /app/apps/web/.next ./apps/web/.next
COPY --from=build /app/apps/web/node_modules ./apps/web/node_modules
# Retain assets at both the process root and the Next project root. `next start apps/web`
# resolves public files from the latter, while the former keeps direct runtime invocations safe.
COPY --from=build /app/apps/web/public ./public
COPY --from=build /app/apps/web/public ./apps/web/public
COPY --from=build /app/apps/web/package.json ./apps/web/package.json
COPY --from=build /app/packages/thinking-orbs ./packages/thinking-orbs
COPY --from=build /app/packages/themes ./packages/themes
EXPOSE 3000
CMD ["node", "apps/web/node_modules/next/dist/bin/next", "start", "apps/web"]
