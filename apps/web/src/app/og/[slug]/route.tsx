import type { NextRequest } from "next/server";
import { ImageResponse } from "next/og";
import { fetchProjectServer } from "@/lib/project-server";
import { getOgFonts } from "@/lib/og-fonts";
import { builderHandle, initialsOf, scoreColor } from "@/lib/format";

function truncateClean(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(" ");
  return `${(lastSpace > maxLen * 0.55 ? slice.slice(0, lastSpace) : slice).trim()}…`;
}

function hexWithAlpha(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  if (h.length !== 6) return `rgba(88, 204, 2, ${alpha})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const cleanSlug = decodeURIComponent(slug).replace(/\.png$/i, "");
  const data = await fetchProjectServer(cleanSlug);
  const proj = data?.project;
  const track = data?.track;

  const projectName = proj?.name?.trim() || "NEAR Hackathon Ship";
  const trackName = track?.name?.trim() || "Open Innovation";
  const trackColor = track?.color || "#58CC02";

  const judgement = proj?.aiJudgement;
  const rawScore = judgement?.overallScore ?? proj?.aiScore ?? null;
  const scoreDisplay = rawScore !== null ? String(Math.round(rawScore)) : "AI";
  const ringColor = rawScore !== null ? scoreColor(rawScore) : "#1CB0F6";
  const grandScore =
    judgement?.grandPrizeScore !== undefined ? Math.round(judgement.grandPrizeScore) : null;

  const verdictTier = judgement?.verdictTier || "Community Review";
  const rawSummary =
    judgement?.headline?.replace(/^[^\w\s]+\s*/, "") ||
    proj?.description ||
    proj?.pitch ||
    "Watch this NEAR Hackathon demo on nearstarter and vote whether the AI Judge got it Right or Wrong.";
  const pitchCopy = truncateClean(rawSummary, 148);

  const handle = proj?.team ? builderHandle(proj.team as Array<{ name: string; isOwner: boolean }>) : "@nearbuilder";
  const initials = initialsOf(projectName);

  const correctCount = proj?.humanCorrectCount ?? 0;
  const wrongCount = proj?.humanIncorrectCount ?? 0;
  const totalVotes = correctCount + wrongCount;

  const markers = (judgement?.techMarkersFound ?? []).slice(0, 2);
  const repoEv = judgement?.repoEvidence;
  const codeStatus = repoEv?.accessible
    ? repoEv.hasContracts && repoEv.hasTests
      ? "Contracts + Tests"
      : repoEv.primaryLanguage
        ? `${repoEv.primaryLanguage} Repo`
        : "Public Repo"
    : proj?.repoUrl
      ? "GitHub Linked"
      : "Submission";

  const criteriaBars = (judgement?.trackCriteria ?? []).slice(0, 3).map((c) => ({
    label:
      c.name === "Execution & Completeness"
        ? "Execution"
        : c.name === "Real, Not Simulated"
          ? "Real Code"
          : c.name === "NEAR Tech Usage"
            ? "NEAR Tech"
            : c.name || "Score",
    score: Math.max(8, Math.min(100, Math.round(c.score ?? 0))),
  }));

  const titleFontSize =
    projectName.length <= 16 ? 50 : projectName.length <= 28 ? 42 : projectName.length <= 42 ? 35 : 30;

  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#0B141A",
          backgroundImage: `radial-gradient(circle at 14% 18%, rgba(88, 204, 2, 0.22), transparent 46%), radial-gradient(circle at 86% 78%, ${hexWithAlpha(trackColor, 0.2)}, transparent 48%)`,
          padding: "36px 46px",
          fontFamily: "Nunito, sans-serif",
          color: "#F3F8FA",
        }}
      >
        {/* Top Bar: Brand Lockup + Track Pill */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            {/* Exact Nearstarter 3D emerald squircle emblem */}
            <svg width="46" height="46" viewBox="0 0 64 64" fill="none">
              <rect x="5" y="7" width="54" height="53" rx="13" fill="#005C37" />
              <rect x="5" y="4" width="54" height="53" rx="13" fill="#00D884" />
              <path
                d="M18.5 5.8H45.5C51.5 5.8 55.5 8.5 57 12.8C54.8 9.8 50.2 7.8 44.5 7.8H19.5C13.8 7.8 9.2 9.8 7 12.8C8.5 8.5 12.5 5.8 18.5 5.8Z"
                fill="#FFFFFF"
                fillOpacity="0.36"
              />
              <path
                d="M17.2 45V19C17.2 16.9 18.9 15.2 21 15.2H22C23.6 15.2 25.1 16.2 25.6 17.8L38.9 41V19C38.9 16.9 40.6 15.2 42.7 15.2H43.3C45.4 15.2 47.1 16.9 47.1 19V45C47.1 47.1 45.4 48.8 43.3 48.8H42.3C40.7 48.8 39.2 47.8 38.7 46.2L25.4 23V45C25.4 47.1 23.7 48.8 21.6 48.8H21C18.9 48.8 17.2 47.1 17.2 45Z"
                fill="#FFFFFF"
              />
              <path
                d="M53 8L54.4 12.2L58.7 13.6L54.4 15L53 19.3L51.6 15L47.3 13.6L51.6 12.2Z"
                fill="#FFC800"
              />
              <circle cx="53" cy="13.6" r="1.2" fill="#FFFFFF" />
            </svg>
            <span
              style={{
                fontFamily: "Fredoka, sans-serif",
                fontSize: "32px",
                fontWeight: 700,
                color: "#58CC02",
                letterSpacing: "-0.02em",
              }}
            >
              nearstarter
            </span>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                borderRadius: "999px",
                border: "2px solid #2A3E49",
                backgroundColor: "#131F24",
                padding: "5px 14px",
                fontSize: "13px",
                fontWeight: 700,
                color: "#9EB3BF",
                letterSpacing: "0.08em",
              }}
            >
              NEAR · AI JUDGE FYP
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              borderRadius: "999px",
              border: `2px solid ${trackColor}`,
              backgroundColor: hexWithAlpha(trackColor, 0.16),
              padding: "7px 18px",
              fontSize: "14px",
              fontWeight: 700,
              color: "#FFFFFF",
              letterSpacing: "0.06em",
              textTransform: "uppercase",
            }}
          >
            {(() => {
              const unique = new Set<string>(
                [proj?.primaryTrack, ...(proj?.tracks ?? [])].filter((s): s is string => Boolean(s)),
              );
              const extraCount = Math.max(0, unique.size - 1);
              return extraCount > 0 ? `${trackName} +${extraCount}` : trackName;
            })()}
          </div>
        </div>

        {/* Center Main Grid: Project Info Left + Tactile AI Judge Card Right */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            gap: "38px",
          }}
        >
          {/* Left Column */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              maxWidth: "690px",
            }}
          >
            {/* Avatar + Builder + Tier */}
            <div style={{ display: "flex", alignItems: "center", gap: "14px", marginBottom: "16px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "52px",
                  height: "52px",
                  borderRadius: "16px",
                  border: `2px solid ${trackColor}`,
                  backgroundColor: hexWithAlpha(trackColor, 0.22),
                  fontFamily: "Fredoka, sans-serif",
                  fontSize: "20px",
                  fontWeight: 700,
                  color: "#FFFFFF",
                }}
              >
                {initials}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                <span style={{ fontSize: "18px", fontWeight: 700, color: "#E3EEF4" }}>
                  {handle}
                </span>
                <span style={{ fontSize: "14px", fontWeight: 700, color: ringColor }}>
                  {verdictTier}
                </span>
              </div>
            </div>

            {/* Project Title */}
            <div
              style={{
                display: "flex",
                fontFamily: "Fredoka, sans-serif",
                fontSize: `${titleFontSize}px`,
                fontWeight: 700,
                lineHeight: 1.08,
                color: "#FFFFFF",
                letterSpacing: "-0.02em",
                marginBottom: "14px",
              }}
            >
              {truncateClean(projectName, 64)}
            </div>

            {/* Pitch / Headline */}
            <div
              style={{
                display: "flex",
                fontSize: "21px",
                fontWeight: 700,
                lineHeight: 1.4,
                color: "#B8CBD5",
                marginBottom: "24px",
              }}
            >
              {pitchCopy}
            </div>

            {/* Evidence + Community Consensus Pills */}
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  borderRadius: "14px",
                  border: "2px solid #2A3E49",
                  backgroundColor: "#131F24",
                  padding: "8px 14px",
                  fontSize: "14px",
                  fontWeight: 700,
                  color: "#E3EEF4",
                }}
              >
                {codeStatus}
              </div>
              {markers.map((marker) => (
                <div
                  key={marker}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    borderRadius: "14px",
                    border: "2px solid rgba(88, 204, 2, 0.35)",
                    backgroundColor: "rgba(88, 204, 2, 0.12)",
                    padding: "8px 14px",
                    fontSize: "14px",
                    fontWeight: 700,
                    color: "#89E219",
                  }}
                >
                  {marker}
                </div>
              ))}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  borderRadius: "14px",
                  border: "2px solid #2A3E49",
                  backgroundColor: "#131F24",
                  padding: "8px 14px",
                  fontSize: "14px",
                  fontWeight: 700,
                  color: totalVotes > 0 ? "#FFC800" : "#9EB3BF",
                }}
              >
                {totalVotes > 0
                  ? `${correctCount} Right · ${wrongCount} Wrong`
                  : "Vote Right or Wrong"}
              </div>
            </div>
          </div>

          {/* Right Column: Tactile Nearstarter AI Judge Scorecard */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "space-between",
              width: "366px",
              borderRadius: "28px",
              border: "2px solid #2A3E49",
              borderBottom: "6px solid #070D11",
              backgroundColor: "#131F24",
              padding: "24px",
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.55)",
            }}
          >
            {/* Header label */}
            <span
              style={{
                fontSize: "12px",
                fontWeight: 700,
                letterSpacing: "0.14em",
                color: "#9EB3BF",
                marginBottom: "14px",
              }}
            >
              AI JUDGE VERDICT
            </span>

            {/* Signature Score Ring */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                width: "124px",
                height: "124px",
                borderRadius: "62px",
                border: `7px solid ${ringColor}`,
                backgroundColor: "#0B141A",
                boxShadow: `0 0 28px ${hexWithAlpha(ringColor, 0.35)}`,
                marginBottom: "12px",
              }}
            >
              <span
                style={{
                  fontFamily: "Fredoka, sans-serif",
                  fontSize: "48px",
                  fontWeight: 700,
                  lineHeight: 1,
                  color: "#FFFFFF",
                }}
              >
                {scoreDisplay}
              </span>
              {rawScore !== null && (
                <span style={{ fontSize: "13px", fontWeight: 700, color: "#879EA9", marginTop: "2px" }}>
                  / 100
                </span>
              )}
            </div>

            {grandScore !== null && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  borderRadius: "999px",
                  backgroundColor: "rgba(255, 200, 0, 0.14)",
                  border: "1px solid rgba(255, 200, 0, 0.35)",
                  padding: "3px 12px",
                  fontSize: "12px",
                  fontWeight: 700,
                  color: "#FFC800",
                  marginBottom: "14px",
                }}
              >
                Grand Prize Fit: {grandScore}/100
              </div>
            )}

            {/* Mini Rubric Criterion Bars */}
            {criteriaBars.length > 0 && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  width: "100%",
                  gap: "8px",
                  marginBottom: "16px",
                }}
              >
                {criteriaBars.map((bar) => (
                  <div key={bar.label} style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "12px",
                        fontWeight: 700,
                        color: "#B8CBD5",
                      }}
                    >
                      <span>{bar.label}</span>
                      <span style={{ color: scoreColor(bar.score) }}>{bar.score}</span>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        width: "100%",
                        height: "7px",
                        borderRadius: "999px",
                        backgroundColor: "#0B141A",
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          width: `${bar.score}%`,
                          height: "7px",
                          borderRadius: "999px",
                          backgroundColor: scoreColor(bar.score),
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Tactile Duolingo-style AI Right / AI Wrong Pills */}
            <div style={{ display: "flex", width: "100%", gap: "10px" }}>
              <div
                style={{
                  display: "flex",
                  flex: 1,
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  borderRadius: "16px",
                  backgroundColor: "#58CC02",
                  border: "2px solid #46A302",
                  borderBottom: "5px solid #46A302",
                  padding: "10px 8px",
                  fontSize: "15px",
                  fontWeight: 700,
                  color: "#0B1C04",
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M5 12.5L10 17.5L19 7"
                    stroke="#0B1C04"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>AI Right</span>
              </div>
              <div
                style={{
                  display: "flex",
                  flex: 1,
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  borderRadius: "16px",
                  backgroundColor: "#FF4B4B",
                  border: "2px solid #EA2B2B",
                  borderBottom: "5px solid #EA2B2B",
                  padding: "10px 8px",
                  fontSize: "15px",
                  fontWeight: 700,
                  color: "#FFFFFF",
                }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M6 6L18 18M18 6L6 18"
                    stroke="#FFFFFF"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                </svg>
                <span>AI Wrong</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer URL & Prompt */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            borderTop: "1px solid #20323C",
            paddingTop: "14px",
          }}
        >
          <span style={{ fontSize: "15px", fontWeight: 700, color: "#879EA9" }}>
            nearstarter.online/p/{truncateClean(cleanSlug, 46)}
          </span>
          <span style={{ fontSize: "15px", fontWeight: 700, color: "#89E219" }}>
            Did the AI Judge get it Right or Wrong?
          </span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts: getOgFonts(),
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=1800, s-maxage=3600",
      },
    },
  );
}
