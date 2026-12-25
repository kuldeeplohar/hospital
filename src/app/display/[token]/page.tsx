import type { Metadata } from "next";
import { DisplayBoard } from "./display-board";

export const metadata: Metadata = { title: "Token display", robots: { index: false } };

export default async function DisplayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <DisplayBoard token={token} />;
}
