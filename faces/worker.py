"""Queue subscriber: one message per uploaded photo."""
import asyncio

from vercel.queue import Message, RetryAfter, subscribe


@subscribe(topic="faces", max_attempts=3)
async def process_photo(message: Message[dict[str, str]]) -> None:
    from pipeline import process_media

    media_id = message.payload["mediaId"]
    try:
        result = await asyncio.to_thread(process_media, media_id)
        print("processed", media_id, result, "delivery", message.metadata.delivery_count)
    except Exception as exc:
        if message.metadata.delivery_count >= 3:
            print("giving up on", media_id, "after 3 attempts:", exc)
            return
        delay = min(300, (2 ** message.metadata.delivery_count) * 5)
        print("retrying", media_id, "in", delay, "s:", exc)
        raise RetryAfter(delay) from exc
