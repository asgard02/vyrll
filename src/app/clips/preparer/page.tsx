"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { ClipCreationPage, parseCreationSource } from "@/components/clips/ClipCreationPage";

function PrepareClipsContents() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const source = parseCreationSource(searchParams);
  useEffect(() => { if (!source) router.replace("/dashboard"); }, [router, source]);
  if (!source) return null;
  return <AppShell activeItem="accueil"><main className="min-h-0 flex-1"><ClipCreationPage source={source} /></main></AppShell>;
}

export default function PrepareClipsPage() {
  return <Suspense fallback={null}><PrepareClipsContents /></Suspense>;
}
