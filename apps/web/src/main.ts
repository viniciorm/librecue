import { calculateTargetDimensions, estimateReadingDuration } from "@openprompter/core";
import "./styles.css";

function mountFoundationShell(): void {
  const root = document.getElementById("app");
  if (!root) return;

  const sampleDimensions = calculateTargetDimensions({ aspect: "16:9", quality: 1080 });
  const sampleEstimate = estimateReadingDuration([
    {
      paragraphs: [
        "OpenPrompter es un teleprompter libre, gratuito y local-first diseñado para funcionar tanto en la web como en un único archivo HTML autónomo sin conexión a Internet."
      ]
    }
  ]);

  const card = document.createElement("section");
  card.className = "foundation-card";

  const badge = document.createElement("span");
  badge.className = "foundation-badge";
  badge.textContent = "Fase 0 · Fundación Arquitectónica Verificada";

  const heading = document.createElement("h1");
  heading.textContent = "OpenPrompter";

  const lead = document.createElement("p");
  lead.textContent =
    "Pipeline unificado verificado: una misma base TypeScript compila tanto la aplicación web modular como el archivo autónomo descargable openprompter.html sin CDN ni dependencias externas. La migración completa del motor de teleprompter y grabación está planificada para la Fase 1.";

  const diag = document.createElement("pre");
  diag.className = "diagnostics";
  diag.textContent = JSON.stringify(
    {
      protocol: window.location.protocol,
      secureContext: window.isSecureContext,
      offlineCapableBundle: true,
      coreCheck1080p: sampleDimensions,
      coreEstimateDemo: sampleEstimate
    },
    null,
    2
  );

  card.replaceChildren(badge, heading, lead, diag);
  root.replaceChildren(card);
}

mountFoundationShell();
