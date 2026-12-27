import { Redis } from '@upstash/redis'

// Watermark of the newest post, read by live-feed polling before it touches Postgres.
// Anything that creates a post must bump it, or open feeds won't pick the post up.
export const FEED_LATEST_KEY = 'feed:latest_post_at'

const redisUrl = process.env.UPSTASH_REDIS_REST_URL
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN
export const feedRedis =
  redisUrl && redisToken ? new Redis({ url: redisUrl, token: redisToken }) : null
