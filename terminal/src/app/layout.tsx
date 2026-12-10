import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AirZk — zkvm.host · STARK zkVM for Gasless Ethereum",
  description:
    "Fully wired full stack: real .zkasm execution, Winterfell/S-Two commitment proofs, 33 AIR constraints, ERC-4337 gasless settlement, Zero-Trust Claim Ledger and a live 12-prover mesh. Prove off-chain · verify on-chain · pay zero gas.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FFC24B",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
