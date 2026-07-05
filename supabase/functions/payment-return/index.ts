function html(status: string) {
  const isSuccess = status === "success";
  const title = isSuccess ? "Payment Received" : "Payment Not Completed";
  const body = isSuccess
    ? "Return to DropZone and click Refresh in the Account tab. Pro unlocks after Lemon Squeezy sends the webhook."
    : "You can close this tab and return to DropZone.";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #020511;
      color: #f4f8ff;
      font-family: Arial, sans-serif;
    }
    main {
      width: min(560px, calc(100vw - 32px));
      padding: 30px;
      border: 1px solid rgba(255,255,255,.14);
      border-radius: 8px;
      background: #080d22;
      text-align: center;
    }
    h1 { margin: 0 0 12px; font-size: 28px; }
    p { margin: 0; color: #aeb8d4; line-height: 1.55; }
  </style>
</head>
<body>
  <main>
    <h1>${title}</h1>
    <p>${body}</p>
  </main>
</body>
</html>`;
}

Deno.serve((req) => {
  const url = new URL(req.url);
  const status = url.searchParams.get("payment") === "success" ? "success" : "failed";

  return new Response(html(status), {
    headers: {
      "Content-Type": "text/html; charset=utf-8"
    }
  });
});
