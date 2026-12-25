"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 24 }}>
        <h1>Something went wrong / कुछ गड़बड़ हो गई</h1>
        <p>Reference: {error.digest ?? "-"}</p>
        <button type="button" onClick={reset} style={{ minHeight: 44, padding: "0 16px" }}>Try again / फिर से कोशिश करें</button>
      </body>
    </html>
  );
}
