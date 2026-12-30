"use client";
import { createContext, useContext, useState } from "react";
import { AccentStyle } from "@/components/accent-style";
import { BrandHeader } from "@/components/brand-mark";
import type { Brand } from "@/lib/brand";

/**
 * Betrieb der Einladung: auf eigener Adresse kennt ihn der Server, auf der gemeinsamen erst die Antwort
 * auf den Einladungs-Token (`InviteSetup`).
 */
const InviteBrandContext = createContext<{ brand: Brand; setBrand: (brand: Brand) => void } | null>(null);

export function InviteBrandProvider({ initial, children }: { initial: Brand; children: React.ReactNode }) {
  const [brand, setBrand] = useState(initial);
  return (
    <InviteBrandContext value={{ brand, setBrand }}>
      <AccentStyle color={brand.accentColor} />
      {children}
    </InviteBrandContext>
  );
}

export function useInviteBrand() {
  const value = useContext(InviteBrandContext);
  if (!value) throw new Error("InviteBrandProvider fehlt");
  return value;
}

export function InviteBrandHeader() {
  return <BrandHeader brand={useInviteBrand().brand} />;
}
