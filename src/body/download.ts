// Only the main window registers a progress listener. Workers and subsequent
// views keep using the normal fetch path.
let report: ((url: string, bytes: number) => void) | undefined;

export function observeDownloads(listener?: typeof report) {
  report = listener;
}

export async function download(url: string) {
  const response = await fetch(url);
  if (!report || !response.ok || !response.body) return response;
  let received = 0;
  const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      report?.(url, received);
      controller.enqueue(chunk);
    },
  }));
  return new Response(stream, { headers: response.headers });
}
