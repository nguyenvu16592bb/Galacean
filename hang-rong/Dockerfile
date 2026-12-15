# Ông Chủ Chợ Lớn — server Go + client tĩnh, deploy Railway (Root Directory: hang-rong)
# Một cổng duy nhất: game tĩnh + /ws + /health + 4 module Pro.

# ---- Build server Go ----
FROM golang:1.23-alpine AS build
WORKDIR /src
COPY server-go/go.mod ./
COPY server-go/*.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /hangrong-server .

# ---- Runtime nhỏ ----
FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata su-exec \
 && addgroup -S game && adduser -S game -G game \
 && mkdir -p /app /data && chown -R game:game /app /data
WORKDIR /app
COPY --from=build /hangrong-server /app/hangrong-server
# Client tĩnh (đúng các thư mục index.html/mapgame tham chiếu)
COPY index.html manifest.webmanifest sw.js /app/
COPY mapgame/ /app/mapgame/
COPY dist/ /app/dist/
COPY vendor/ /app/vendor/
COPY assets/ /app/assets/

# Railway cấp PORT; HOST phải 0.0.0.0 (mặc định code là 127.0.0.1).
# Dữ liệu bền nằm trên Volume mount /data (thêm trong Railway → Settings → Volumes).
ENV HOST=0.0.0.0 \
    STATIC_DIR=/app \
    DATA_FILE=/data/hangrong-data.json \
    PVP_DATA_FILE=/data/hangrong-pvp.json \
    SOCIAL_DATA_FILE=/data/hangrong-social.json \
    NEIGHBOR_DATA_FILE=/data/hangrong-neighbor.json \
    SHOPPRO_DATA_FILE=/data/hangrong-shoppro.json \
    INTERACTION_DATA_FILE=/data/hangrong-interaction.json \
    STREET_DATA_FILE=/data/hangrong-street.json \
    INVENTORY_DATA_FILE=/data/hangrong-inventory.json \
    GUILD_DATA_FILE=/data/hangrong-guild.json \
    CITY_DATA_FILE=/data/hangrong-city.json \
    STREET_WORLD_DATA_FILE=/data/hangrong-street-world.json \
    TUTORIAL_DATA_FILE=/data/hangrong-tutorial.json \
    FEATURE_FLAGS_FILE=/data/hangrong-features.json
EXPOSE 8080
# Volume Railway mount /data thuộc root: chown rồi hạ quyền chạy bằng user game.
CMD ["sh", "-c", "mkdir -p /data && chown game:game /data 2>/dev/null; exec su-exec game /app/hangrong-server"]
