import type { Metadata } from "next";
import { DocLinkForm } from "./doclink-form";

export const metadata: Metadata = { title: "Your document", robots: { index: false } };

export default async function DocLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4">
      <h1 className="text-2xl font-semibold">Your document / आपका दस्तावेज़</h1>
      <p className="mt-2 text-muted-foreground">Enter the patient&apos;s date of birth to open it. / खोलने के लिए मरीज़ की जन्म तारीख डालें।</p>
      <DocLinkForm token={token} />
    </main>
  );
}
