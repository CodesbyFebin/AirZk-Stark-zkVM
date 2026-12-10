"use client";
// AirZk — root application: scenes, phases, settings persistence (server records), keyboard shortcuts.
// Fully wired: boot / terminal / prooflab / gasless / halt scenes, all backed by /api/actions.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import {
  Settings, DEFAULTS, ReceiptSummary, GOLD, LINE,
} from "./consts";
import { Header, CustomizeDrawer, HelpModal } from "./ui";
import { Landing, BootScreen } from "./scenes-boot";
import { TerminalScreen } from "./scenes-cli";
import { ProofLab } from "./scenes-lab";
import { GaslessScreen } from "./scenes-gasless";
import { HaltScreen } from "./scenes-halt";

type Scene = "boot" | "cli" | "prooflab" | "gasless" | "halt";
const SCENE_ORDER: Scene[] = ["boot", "cli", "prooflab", "gasless", "halt"];

export default function AirzkApp() {
  const [phase, setPhase] = useState<"landing" | "app">("landing");
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [scene, setScene] = useState<Scene>("boot");
  const [scenesOpen, setScenesOpen] = useState(false);
  const [auto, setAuto] = useState(false);
  const [autoElapsed, setAutoElapsed] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [focusReceipt, setFocusReceipt] = useState<ReceiptSummary | null>(null);
  const sceneRef = useRef<Scene>("boot");
  sceneRef.current = scene;

  // ---- settings load (server records)
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await api<{ records: { id: string; value: any }[] }>("records.list", { collection: "airzk_settings" });
        const rec = data?.records?.[0];
        if (alive && rec?.value) {
          const v = rec.value;
          const bs = ["60s", "30s", "10s", "Instant"].includes(v.bootSpeed) ? v.bootSpeed : "60s";
          setSettings({ ...DEFAULTS, ...v, bootSpeed: bs });
          setSettingsId(rec.id);
        }
      } catch {}
      if (alive) setSettingsLoaded(true);
    })();
    return () => { alive = false; };
  }, []);

  // ---- settings save (debounced, server records)
  useEffect(() => {
    if (!settingsLoaded) return;
    setSaveState("Saving…");
    const t = setTimeout(async () => {
      try {
        if (settingsId) {
          await api("records.replace", { collection: "airzk_settings", id: settingsId, value: settings });
        } else {
          const created = await api<{ id: string }>("records.create", { collection: "airzk_settings", value: settings });
          if (created?.id) setSettingsId(created.id);
        }
        setSaveState("Saved to server");
      } catch {
        setSaveState("Not saved — backend unavailable");
      }
    }, 700);
    return () => clearTimeout(t);
  }, [settings, settingsLoaded, settingsId]);

  // ---- auto-cycle
  useEffect(() => {
    if (!auto) { setAutoElapsed(0); return; }
    const t = setInterval(() => setAutoElapsed((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, [auto]);
  useEffect(() => {
    if (auto && autoElapsed >= 20) { setAutoElapsed(0); cycleScene(1); }
  }, [autoElapsed, auto]);

  // ---- keyboard shortcuts (1-6)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      if (customOpen || helpOpen) return;
      if (e.key === "1") selectScene("boot");
      if (e.key === "2") selectScene("cli");
      if (e.key === "3") selectScene("prooflab");
      if (e.key === "4") selectScene("gasless");
      if (e.key === "5") selectScene("halt");
      if (e.key === "6") setPhase("landing");
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [customOpen, helpOpen]);

  // ---- scene navigation
  const enterApp = (s: Scene) => { setPhase("app"); setScene(s); window.scrollTo({ top: 0 }); };
  const selectScene = (s: any) => {
    setScenesOpen(false);
    if (s === "landing") { setPhase("landing"); setScene("boot"); window.scrollTo({ top: 0 }); return; }
    if (s === "boot") { setScene("boot"); setPhase("app"); window.scrollTo({ top: 0 }); return; }
    enterApp(s as Scene);
  };
  const cycleScene = (dir: 1 | -1) => {
    const idx = SCENE_ORDER.indexOf(sceneRef.current);
    selectScene(SCENE_ORDER[(idx + dir + SCENE_ORDER.length) % SCENE_ORDER.length]);
  };
  const resetScene = () => { if (scene === "boot") selectScene("boot"); else enterApp(scene); };
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) { await document.exitFullscreen(); setIsFullscreen(false); }
      else { await document.documentElement.requestFullscreen(); setIsFullscreen(true); }
    } catch { setIsFullscreen(!!document.fullscreenElement); }
  };

  // ---- live proof (real server round-trip, then open Proof Lab on the new receipt)
  const runLiveProof = useCallback(async () => {
    try {
      const r = await api<{ receipt: ReceiptSummary }>("program.prove", {
        src: `; GCD(48,18) live\n.init r0=48, r1=18\n  SUB r0, r0, r1\n  SUB r0, r0, r1\n  SUB r1, r1, r0\n  SUB r0, r0, r1\n  SUB r0, r0, r1\n  ADD r0, r1, r0\n  HALT`,
        backend: "winterfell",
        label: "gcd_live.airzk",
      });
      setFocusReceipt(r.receipt);
      enterApp("prooflab");
    } catch {
      enterApp("prooflab");
    }
  }, []);

  return (
    <div style={{ boxSizing: "border-box", paddingTop: "var(--safe-area-inset-top)", background: "#000", color: "#FFE9B0", minHeight: "100vh" }} className="overflow-x-clip">
      <div className="scanlines pointer-events-none fixed inset-0 z-[1]" aria-hidden="true" />
      {phase === "landing" && (
        <div className="relative z-[2] mx-auto flex min-h-[calc(100vh-var(--safe-area-inset-top))] w-full max-w-[1240px] flex-col px-3 pb-4 pt-3 sm:px-6">
          <Landing
            onLaunch={() => enterApp("boot")}
            onLive={() => void runLiveProof()}
            onAir={() => enterApp("cli")}
            onGasless={() => enterApp("gasless")}
          />
        </div>
      )}
      {phase === "app" && (
        <>
          <Header
            scene={scene}
            cycle={cycleScene}
            scenesOpen={scenesOpen} setScenesOpen={setScenesOpen}
            auto={auto} setAuto={setAuto}
            onReset={resetScene}
            onHelp={() => setHelpOpen(true)}
            onReplay={() => { setPhase("landing"); setScene("boot"); window.scrollTo({ top: 0, behavior: "smooth" }); }}
            onFullscreen={() => void toggleFullscreen()}
            isFullscreen={isFullscreen}
            onCustomize={() => setCustomOpen(true)}
            onSelectScene={selectScene}
            onDemo={() => { enterApp("cli"); }}
          />
          <div className="relative z-[2] mx-auto flex min-h-[calc(100vh-var(--safe-area-inset-top))] w-full max-w-[1240px] flex-col px-3 pb-4 pt-3 sm:px-6">
            {scene === "boot" && <BootScreen key={String(settings.bootSpeed) + String(settings.bootTheme)} settings={settings} onDone={() => enterApp("cli")} onCustomize={() => setCustomOpen(true)} />}
            {scene === "cli" && (
              <TerminalScreen
                settings={settings}
                setSettings={setSettings}
                onBoot={() => enterApp("boot")}
                onCustomize={() => setCustomOpen(true)}
                onProofLab={() => enterApp("prooflab")}
                onHalt={() => enterApp("halt")}
                onGasless={() => enterApp("gasless")}
                lastReceipt={focusReceipt}
                setLastReceipt={setFocusReceipt}
              />
            )}
            {scene === "prooflab" && <ProofLab onCustomize={() => setCustomOpen(true)} focusReceiptId={focusReceipt?.id ?? null} />}
            {scene === "gasless" && <GaslessScreen onTerminal={() => enterApp("cli")} />}
            {scene === "halt" && <HaltScreen />}
          </div>
        </>
      )}
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
      {customOpen && <CustomizeDrawer settings={settings} setSettings={setSettings} saveState={saveState} onClose={() => setCustomOpen(false)} />}
    </div>
  );
}
