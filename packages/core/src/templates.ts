import { createEmptyProject, generateId } from "./project-ops.js";
import type { Project, SupportedLocale } from "./schemas.js";

export interface ProjectTemplateDescriptor {
  id: string;
  locale: SupportedLocale;
  title: string;
  summary: string;
  build: () => Project;
}

export const BUILTIN_TEMPLATES: readonly ProjectTemplateDescriptor[] = [
  {
    id: "blank-es",
    locale: "es",
    title: "Proyecto en blanco",
    summary: "Comienza desde cero con un primer bloque vacío listo para escribir o pegar.",
    build: () => createEmptyProject({ name: "Nuevo proyecto", locale: "es" })
  },
  {
    id: "pitch-2min-es",
    locale: "es",
    title: "Pitch de producto (2 min)",
    summary: "Estructura en 4 bloques: apertura, caso real, demostración y cierre.",
    build: () => {
      const base = createEmptyProject({
        name: "Pitch de Producto (2 min)",
        locale: "es",
        description: "Estructura ágil en 4 escenas para presentar un proyecto o iniciativa."
      });
      return {
        ...base,
        script: {
          ...base.script,
          blocks: [
            {
              id: generateId("blk"),
              title: "1. Apertura y problema",
              notes: "Cámara frontal, plano medio, energía cercana.",
              paragraphs: [
                "Hola, soy [tu nombre] y hoy quiero mostrarte cómo resolvemos un problema cotidiano de forma simple y abierta.",
                "Cada vez que alguien intenta grabar una presentación clara, pierde tiempo alternando entre notas dispersas y tomas repetidas."
              ]
            },
            {
              id: generateId("blk"),
              title: "2. Contexto humano",
              paragraphs: [
                "Pensemos en cualquier docente, desarrollador o creadora independiente que necesita comunicar una idea en dos minutos.",
                "Lo único que necesita es mirar cerca de la cámara con naturalidad y mantener el ritmo sin perder su privacidad."
              ]
            },
            {
              id: generateId("blk"),
              title: "3. Solución en acción",
              notes: "Mostrar flujo principal paso a paso.",
              paragraphs: [
                "Nuestra propuesta divide el discurso en bloques claros, calcula el tiempo real de lectura y adapta el formato a horizontal o vertical.",
                "Todo ocurre localmente en tu navegador o desde un único archivo descargable sin conexión."
              ]
            },
            {
              id: generateId("blk"),
              title: "4. Impacto y cierre",
              paragraphs: [
                "Al eliminar barreras técnicas y suscripciones, cualquier comunidad puede contar su propia historia con calidad profesional.",
                "Te invitamos a probarlo y construir con nosotros. Muchas gracias."
              ]
            }
          ]
        }
      };
    }
  },
  {
    id: "software-demo-es",
    locale: "es",
    title: "Demostración de software",
    summary: "Guion en 3 escenas orientado a demos técnicas y lanzamientos open source.",
    build: () => {
      const base = createEmptyProject({
        name: "Demo Técnica de Software",
        locale: "es",
        description: "Guion breve para demostrar funcionalidades clave sin improvisar."
      });
      return {
        ...base,
        script: {
          ...base.script,
          targetWordsPerMinute: 125,
          blocks: [
            {
              id: generateId("blk"),
              title: "1. Qué vamos a ver",
              notes: "Cámara completa · 15-20 segundos",
              paragraphs: [
                "En esta demostración veremos en menos de dos minutos cómo configurar y ejecutar el flujo completo desde cero."
              ]
            },
            {
              id: generateId("blk"),
              title: "2. Recorrido funcional",
              notes: "Voz pausada mientras ejecutas las acciones clave",
              paragraphs: [
                "Primero creamos un proyecto nuevo o importamos nuestro archivo estructurado.",
                "A continuación ajustamos los parámetros principales y verificamos el diagnóstico en tiempo real antes de confirmar."
              ]
            },
            {
              id: generateId("blk"),
              title: "3. Próximos pasos",
              notes: "Volver a cámara · llamada a la acción",
              paragraphs: [
                "Puedes descargar la versión actual desde el repositorio y revisar la documentación para integrarlo en tu propio flujo. Gracias por ver."
              ]
            }
          ]
        }
      };
    }
  },
  {
    id: "blank-en",
    locale: "en",
    title: "Blank Project",
    summary: "Start from scratch with an empty block ready for writing or pasting.",
    build: () => createEmptyProject({ name: "New Project", locale: "en" })
  },
  {
    id: "pitch-2min-en",
    locale: "en",
    title: "2-Minute Product Pitch",
    summary: "Four-scene spoken pitch: hook, user story, live walkthrough, and closing.",
    build: () => {
      const base = createEmptyProject({
        name: "2-Minute Product Pitch",
        locale: "en",
        description: "Clear 4-block structure for open-source launches, talks, or hackathons."
      });
      return {
        ...base,
        script: {
          ...base.script,
          blocks: [
            {
              id: generateId("blk"),
              title: "1. Hook & Problem",
              notes: "Face to camera, steady conversational pace.",
              paragraphs: [
                "Hi, I'm [your name], and today I want to share a simpler way to solve an everyday communication problem.",
                "Recording a concise presentation shouldn't require cloud accounts, complex editing suites, or looking away from the lens."
              ]
            },
            {
              id: generateId("blk"),
              title: "2. Real-World Story",
              paragraphs: [
                "Imagine an educator, developer, or community organizer preparing a short update on a tight deadline.",
                "They just want clean pacing near the camera and full ownership of their recordings."
              ]
            },
            {
              id: generateId("blk"),
              title: "3. Solution Walkthrough",
              notes: "Highlight core workflow in three clear beats.",
              paragraphs: [
                "With structured scene blocks, live reading-time estimates, and distortion-free framing, every take stays natural and focused.",
                "Everything runs locally in your browser—even from a single offline HTML file."
              ]
            },
            {
              id: generateId("blk"),
              title: "4. Vision & Call to Action",
              paragraphs: [
                "By keeping the tool free, open source, and privacy-first, anyone can deliver clear messages from any computer or phone.",
                "Try it out today and let us know what you build. Thank you."
              ]
            }
          ]
        }
      };
    }
  },
  {
    id: "software-demo-en",
    locale: "en",
    title: "Software Walkthrough Demo",
    summary: "Three-part technical demo script paced at 125 WPM for clear explanations.",
    build: () => {
      const base = createEmptyProject({
        name: "Software Walkthrough Demo",
        locale: "en",
        description: "Structured technical demo script with cue notes."
      });
      return {
        ...base,
        script: {
          ...base.script,
          targetWordsPerMinute: 125,
          blocks: [
            {
              id: generateId("blk"),
              title: "1. Goal Overview",
              notes: "Camera intro · 15 seconds",
              paragraphs: [
                "In the next ninety seconds, I will show how to go from a blank workspace to a verified output."
              ]
            },
            {
              id: generateId("blk"),
              title: "2. Core Workflow",
              notes: "Measured pace to match UI actions",
              paragraphs: [
                "First, we load our structured input and inspect the live validation summary.",
                "Next, we adjust output parameters and confirm that actual device capabilities match what we requested."
              ]
            },
            {
              id: generateId("blk"),
              title: "3. Wrap-Up",
              notes: "Closing summary",
              paragraphs: [
                "All documentation and examples are available in the repository so you can reproduce this locally in minutes."
              ]
            }
          ]
        }
      };
    }
  }
];

export function getTemplatesForLocale(locale: SupportedLocale): ProjectTemplateDescriptor[] {
  return BUILTIN_TEMPLATES.filter((t) => t.locale === locale);
}
