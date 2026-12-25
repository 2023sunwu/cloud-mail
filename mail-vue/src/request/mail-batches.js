// Keep bulk mail actions within D1 statement and bind limits.
export async function mailBatches(ids, size, send) {
    for (let offset = 0; offset < ids.length; offset += size) {
        await send(ids.slice(offset, offset + size));
    }
}
