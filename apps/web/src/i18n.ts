import type { SupportedLocale } from "@openprompter/core";

export const UI_STRINGS = {
  es: {
    appTitle: "LibreCue",
    appTagline: "Tus palabras. Tu voz. Tu libertad.",
    navProjects: "Proyectos",
    navEditor: "Editor de guion",
    navPrompter: "Solo Teleprompter",
    navStudio: "Grabación",
    navReview: "Revisar toma",
    downloadOfflineHtml: "Descargar HTML offline",
    shortcutsBtn: "Atajos (?)",
    langLabel: "Idioma",
    storageIndexedDb: "Guardado automático (IndexedDB)",
    storageLocalStorage: "Guardado local (localStorage)",
    storageMemoryOnly: "Modo memoria (exporta JSON para conservar cambios)",
    storageQuotaWarn:
      "Espacio de almacenamiento local casi lleno. Descarga tu toma y exporta tus proyectos en JSON.",
    unsavedTakeBadge: "Toma pendiente de guardar",
    // Proyectos
    projectsHeading: "Proyectos locales",
    projectsSub:
      "Tus proyectos se guardan localmente en este navegador. Puedes exportarlos en JSON o Markdown para respaldarlos o compartirlos.",
    newBlankProject: "+ Proyecto vacío",
    fromTemplatesHeading: "Crear desde plantilla",
    useTemplateBtn: "Usar plantilla",
    importJsonBtn: "Importar proyecto (.json)",
    importTextMdBtn: "Importar archivo (.md / .txt)",
    pasteFromAiBtn: "Pegar guion / IA",
    activeBadge: "Activo",
    openEditorBtn: "Editar guion",
    openPrompterBtn: "Abrir teleprompter",
    exportJsonBtn: "Exportar JSON",
    exportMdBtn: "Exportar Markdown",
    duplicateProjectBtn: "Duplicar",
    deleteProjectBtn: "Eliminar",
    confirmDeleteProject: "¿Eliminar este proyecto? Esta acción no se puede deshacer.",
    blocksCountLabel: "bloques",
    wordsCountLabel: "palabras",
    estDurationLabel: "Duración estimada",
    // Modal Pegar Guion / IA
    pasteModalTitle: "Pegar guion o respuesta de asistente de IA",
    pasteModalDesc:
      "Pega texto plano, Markdown con encabezados (## Escena) o un JSON compatible con openprompter.project.v1. No se requiere servidor MCP ni claves API.",
    copyAiPromptBtn: "Copiar prompt sugerido para IA",
    aiPromptCopied: "Prompt copiado al portapapeles.",
    pasteTextareaPlaceholder:
      "# Título del proyecto\n\n## 1. Apertura\n> Mirar directo a la lente\n\nHola, bienvenidos a esta presentación...\n\n## 2. Demostración\nAquí explicamos el paso principal...",
    createFromPasteBtn: "Crear proyecto desde texto",
    cancelBtn: "Cancelar",
    closeBtn: "Cerrar",
    // Editor de guion
    editorHeading: "Editor de guion por bloques",
    projectNameLabel: "Nombre del proyecto",
    projectDescLabel: "Descripción opcional",
    wpmLabel: "Velocidad oral objetivo (palabras/min)",
    wpmDurationHint:
      "Calcula la duración estimada del guion; ajusta el desplazamiento en Teleprompter o Grabación.",
    totalReadingTime: "Tiempo total estimado",
    addBlockBtn: "+ Nuevo bloque",
    blockNameLabel: "Nombre del bloque",
    blockNotesLabel: "Notas escénicas / cámara (opcional, no se leen en voz alta)",
    blockTextLabel: "Texto del bloque (separa párrafos con una línea en blanco)",
    blockTextPlaceholder: "Escribe aquí el texto que leerás frente a la cámara...",
    moveUpBtn: "↑ Subir",
    moveDownBtn: "↓ Bajar",
    duplicateBlockBtn: "Duplicar",
    deleteBlockBtn: "Eliminar",
    goToPrompterBtn: "Ir a Solo Teleprompter →",
    goToStudioBtn: "Preparar grabación →",
    // Teleprompter
    prompterStart: "▶ Iniciar lectura",
    prompterPause: "⏸ Pausar lectura",
    prompterReset: "↺ Reiniciar arriba",
    prompterFullscreen: "⛶ Pantalla completa",
    prompterExitFullscreen: "Salir de pantalla completa",
    prompterSpeed: "Velocidad",
    prompterFontSize: "Tamaño",
    speedDecAria: "Reducir velocidad de desplazamiento",
    speedIncAria: "Aumentar velocidad de desplazamiento",
    fontDecAria: "Reducir tamaño de texto (A−)",
    fontIncAria: "Aumentar tamaño de texto (A+)",
    effectiveWpmSuffix: "PPM aprox.",
    studioReadingHeading: "Ajustes rápidos de lectura del teleprompter",
    studioReadingSampleFallback: "Así se verá el tamaño real de tu guion cerca de la cámara.",
    prompterLineHeight: "Interlineado",
    prompterWidth: "Ancho columna",
    prompterCompactMode: "Lectura compacta (foco central)",
    prompterGuidePos: "Altura guía",
    prompterVerticalOffset: "Margen superior texto",
    prompterHorizontalAlign: "Alineación horizontal",
    alignLeft: "Izquierda",
    alignCenter: "Centro",
    alignRight: "Derecha",
    prompterHorizontalOffset: "Desplazamiento lateral",
    previewShowLabel: "Mostrar vista previa",
    previewHideBtn: "Ocultar cámara",
    previewShowBtn: "Mostrar cámara",
    previewPosLabel: "Posición vista previa",
    posTopLeft: "Arriba izquierda",
    posTopRight: "Arriba derecha",
    posBottomLeft: "Abajo izquierda",
    posBottomRight: "Abajo derecha",
    hideAllControlsBtn: "Ocultar controles",
    showAllControlsBtn: "Mostrar controles",
    exitImmersiveBtn: "← Editor",
    resetModeDefaultsBtn: "↺ Restaurar modo",
    layoutModeLabel: "Modo de lectura",
    layoutAuto: "Automático",
    layoutStandard: "Estándar",
    layoutNotebook: "Notebook",
    layoutMobile: "Celular",
    layoutDesktop: "Escritorio",
    layoutHardware: "Teleprompter físico",
    layoutSuggestedPrefix: "Sugerido",
    layoutDescAuto: "Elige automáticamente la mejor distribución según tu pantalla y orientación.",
    layoutDescStandard: "Barra superior clásica con vista previa y zona de lectura debajo.",
    layoutDescNotebook:
      "Texto al ras del borde superior y centrado bajo la cámara del portátil, sin barras arriba.",
    layoutDescMobile:
      "Adaptado a teléfonos y tablets en vertical u horizontal, respetando áreas seguras.",
    layoutDescDesktop:
      "Posición horizontal y vertical ajustable para monitores externos y cámaras laterales.",
    layoutDescHardware:
      "Fondo negro puro, espejo y controles ocultables para equipos con cristal reflectante.",
    showRecordingControlsBtn: "⚙ Ajustes de lectura ▲",
    hideRecordingControlsBtn: "⚙ Ocultar ajustes ▼",
    prompterContinuous: "Leer todos los bloques seguidos",
    prompterSingleBlock: "Leer solo bloque seleccionado",
    prompterSelectBlock: "Bloque actual",
    prompterMirrorH: "Espejo texto (H)",
    prompterMirrorV: "Espejo texto (V)",
    prompterGuide: "Guía línea de lectura",
    prompterShowTitles: "Mostrar títulos de bloques",
    prompterShowNotes: "Mostrar notas escénicas",
    mcpConnectedBadge: "MCP conectado (127.0.0.1)",
    mcpReconnectingBadge: "Reconectando MCP…",
    mcpDisconnectedBadge: "MCP desconectado",
    mcpPendingSyncBadge: "Cambios pendientes de sincronización",
    mcpConflictBadge: "Conflicto de versiones",
    mcpReconnectBtn: "↻ Reconectar",
    mcpPairBtn: "🔗 Emparejar MCP",
    mcpDisconnectRevokeBtn: "✕ Desconectar",
    mcpDisconnectConfirm:
      "¿Desconectar y revocar esta sesión MCP? Podrás seguir usando LibreCue localmente y volver a emparejar cuando quieras.",
    mcpPairPrompt:
      "Pega la URL de emparejamiento (#pairCode=...) o ejecuta open_teleprompter desde tu asistente MCP:",
    mcpPairFailedToast:
      "No se pudo validar el código de emparejamiento. Ejecuta open_teleprompter desde tu asistente para generar uno nuevo.",
    mcpRecordingHoldTitle:
      "Cambio externo desde MCP retenido para proteger tu lectura durante la grabación.",
    mcpConflictHoldTitle:
      "Edición simultánea detectada con MCP. Tu trabajo local está intacto: elige cómo resolverlo.",
    mcpAcceptRemoteBtn: "Aplicar versión MCP",
    mcpKeepLocalBtn: "Conservar mi versión",
    mcpForkAndAcceptBtn: "Guardar copia local y aplicar MCP",
    wakeLockActive: "Pantalla activa (Wake Lock)",
    eyeLineHint: "Zona de lectura cercana a la cámara",
    emptyBlockPlaceholder: "(Este bloque aún no tiene texto. Edítalo en «Editor de guion».)",
    // Estudio de grabación
    studioSetupHeading: "Configuración de grabación",
    studioModeLabel: "Modo de captura",
    modeVideoAudio: "Cámara + micrófono",
    modeAudioOnly: "Solo audio (micrófono)",
    modeVideoSilent: "Solo cámara (sin audio)",
    modeScreenCam: "Pantalla + cámara + micrófono",
    modeScreenMic: "Pantalla + micrófono",
    modeScreenOnly: "Solo pantalla",
    captureSystemAudioLabel:
      "Incluir audio del sistema o pestaña (según compatibilidad del navegador)",
    enableScreenDevicesBtn: "Seleccionar pantalla y activar dispositivos",
    diagDisplaySurface: "Pantalla / superficie real",
    diagOverlayCamera: "Cámara flotante real",
    diagSystemAudio: "Audio de sistema",
    diagSystemAudioCaptured: "Capturado",
    diagSystemAudioUnavailable: "Solicitado, no entregado por la fuente o navegador",
    diagBackgroundFpsNote:
      "Nota: si la pestaña pasa a segundo plano durante una demo, el navegador puede reducir los FPS del lienzo respecto al objetivo solicitado.",
    errDisplayMediaUnsupported:
      "Este navegador o dispositivo no soporta captura de pantalla (getDisplayMedia). Usa un navegador de escritorio en HTTPS/localhost o cambia a cámara/audio.",
    cameraDeviceLabel: "Cámara",
    micDeviceLabel: "Micrófono",
    defaultDeviceOption: "Dispositivo predeterminado del sistema",
    refreshDevicesBtn: "↻ Actualizar dispositivos",
    aspectLabel: "Relación de aspecto",
    aspect16x9: "16:9 · Horizontal",
    aspect9x16: "9:16 · Vertical (Móvil/Reels)",
    aspect4x3: "4:3 · Clásico",
    aspect3x4: "3:4 · Retrato",
    aspect1x1: "1:1 · Cuadrado",
    aspect21x9: "21:9 · Panorámico",
    aspectCustom: "Personalizado",
    customWidthLabel: "Proporción ancho",
    customHeightLabel: "Proporción alto",
    qualityLabel: "Resolución base",
    fpsLabel: "Cuadros por segundo (FPS)",
    cameraMirrorLabel: "Espejo de cámara en vista previa (solo visual local)",
    cameraMirrorRecordLabel: "Espejo de cámara en grabación (archivo final)",
    previewExactRecordedToggle: "Previsualizar espejo exacto del archivo grabado",
    floatingCamSectionHeading: "Cámara flotante configurable (D2)",
    floatingCamVisibleLabel: "Mostrar cámara flotante en la grabación",
    floatingCamHideQuickBtn: "📷 Ocultar cámara",
    floatingCamShowQuickBtn: "📷 Mostrar cámara",
    floatingCamShapeLabel: "Forma",
    floatingCamShapeCircle: "Circular (burbuja)",
    floatingCamShapeRect: "Rectangular redondeada",
    floatingCamCornerLabel: "Esquina",
    floatingCamSizeLabel: "Tamaño",
    floatingCamSizeSmall: "Pequeño (15 %)",
    floatingCamSizeMedium: "Mediano (22 % · predeterminado)",
    floatingCamSizeLarge: "Grande (32 %)",
    floatingCamSizeCustom: "Personalizado",
    floatingCamCustomScaleLabel: "Escala personalizada (%)",
    floatingCamMarginLabel: "Margen al borde (%)",
    floatingCamResetBtn: "↺ Restaurar burbuja predeterminada",
    // D3 — Teleprompter flotante para demostraciones
    openFloatingPrompterBtn: "⧉ Teleprompter flotante",
    closeFloatingPrompterBtn: "✕ Cerrar flotante",
    floatingVenueDocPip: "Document PiP",
    floatingVenuePopup: "Ventana compacta",
    floatingSnapCameraTitle: "Posicionar arriba centrado cerca de la cámara",
    floatingDocPipDragHint: "Arrastra esta ventana justo debajo de tu cámara física",
    monitorCapturePipWarning:
      "Aviso para demostraciones: Al capturar la pantalla completa (escritorio/monitor), el teleprompter flotante aparecerá en la grabación. Si quieres ocultarlo del video, comparte una «Ventana» o «Pestaña» específica, o mueve el teleprompter a un segundo monitor.",
    windowCapturePipSafeNote:
      "Capturando ventana o pestaña específica: el teleprompter flotante no se incluirá en el video grabado.",
    floatingMonitorWarningShort:
      "⚠ Captura de escritorio completo: esta ventana flotante puede verse en la grabación (elige Ventana/Pestaña para ocultarla).",
    floatingPrompterBlockedToast:
      "El navegador bloqueó la ventana flotante. Permite ventanas emergentes para LibreCue o usa el Modo Notebook.",
    floatingActiveInMainBanner:
      "Teleprompter flotante activo y sincronizado con el motor principal de lectura.",
    finalCompositionHeading: "Previsualización de la composición final y diagnóstico",
    autoScrollOnRecordLabel: "Iniciar teleprompter automáticamente al grabar",
    countdownLabel: "Cuenta regresiva",
    countdownOff: "Sin cuenta (0 s)",
    enableDevicesBtn: "Activar cámara / micrófono",
    releaseDevicesBtn: "Liberar dispositivos",
    prepareRecordBtn: "Preparar grabación",
    rehearsalModeBadge: "MODO ENSAYO",
    rehearsalShortBadge: "ENSAYO",
    exitRehearsalBtn: "← Configuración",
    recordFromCurrentPosLabel: "Desde posición actual",
    startRecordBtn: "● Iniciar grabación",
    startRecordShortBtn: "● Grabar",
    stopRecordBtn: "■ Detener grabación",
    cancelCountdownBtn: "✕ Cancelar cuenta regresiva",
    micActivityLabel: "Nivel de micrófono",
    micSilentHint: "Habla para comprobar entrada de audio",
    // Diagnóstico multimedia honesto
    diagHeading: "Diagnóstico real de captura",
    diagRequested: "Solicitado",
    diagActualSensor: "Sensor físico real",
    diagEffectiveOutput: "Salida efectiva",
    diagPendingActivation: "Activa los dispositivos para inspeccionar el sensor real.",
    diagAudioOnlyMode: "Modo solo audio activo (cámara apagada y liberada).",
    diagUpscaleWarning:
      "Nota técnica: El sensor físico entrega menor resolución que la solicitada. La salida se recorta/escala al formato elegido, pero no añade detalle óptico adicional.",
    diagCropInfo: "Recorte central proporcional activo (sin deformación).",
    diagNativeInfo: "Captura directa en relación nativa del sensor.",
    // Errores multimedia y file://
    fileProtocolNoticeTitle: "Ejecutando desde archivo local (file://)",
    fileProtocolNoticeBody:
      "El teleprompter, editor e importación/exportación funcionan al 100 % sin conexión. Si tu navegador bloquea la cámara o el almacenamiento bajo file://, puedes probar en Chrome/Edge de escritorio, iniciar un servidor local en 127.0.0.1 o usar el modo Solo Teleprompter.",
    errPermissionDenied:
      "Permiso denegado para cámara o micrófono. Revisa el icono de permisos en la barra de direcciones del navegador o usa el modo «Solo Teleprompter».",
    errDeviceNotFound:
      "No se encontró cámara o micrófono disponible para el modo seleccionado. Conecta un dispositivo o cambia el modo de captura.",
    errDeviceBusy:
      "El dispositivo está siendo utilizado por otra aplicación (p. ej. Zoom, Meet u OBS). Ciérrala e inténtalo nuevamente.",
    errInsecureContext:
      "Este navegador restringe el acceso a cámara y micrófono en contextos no seguros (como file:// o content://). El modo «Solo Teleprompter» sigue completamente operativo; para grabar, abre la aplicación web en HTTPS o http://127.0.0.1.",
    errGenericMedia: "No fue posible inicializar la captura multimedia:",
    // Grabación activa y Revisión de toma
    recordingInCountdown: "Comenzando grabación en",
    recordingActiveLabel: "GRABANDO",
    reviewHeading: "Revisión de toma activa",
    reviewEmpty:
      "Todavía no hay una toma activa en esta sesión. Configura tus dispositivos en «Grabación» cuando quieras registrar audio o video.",
    recoveredPlayableBanner:
      "Se recuperó y verificó una grabación interrumpida de la sesión anterior. Descárgala antes de iniciar una nueva toma.",
    recoveredCorruptBanner:
      "Se detectaron fragmentos de una grabación interrumpida, pero el contenedor multimedia quedó incompleto y el navegador no puede reproducirlo directamente. Puedes descargar los datos brutos para intentar repararlos externamente o descartarlos.",
    downloadTakeBtn: "⬇ Descargar archivo de grabación",
    downloadTriggeredHint:
      "Se abrió la descarga del navegador. Si completaste el guardado en tu dispositivo, márcala como guardada para habilitar nuevas tomas sin advertencias.",
    confirmSavedBtn: "✓ Confirmar que ya guardé este archivo",
    savedConfirmedBadge: "Guardado confirmado por el usuario",
    discardTakeBtn: "Descartar toma",
    confirmDiscardTake:
      "¿Descartar definitivamente esta toma? Si no la guardaste en tu disco, no podrá recuperarse.",
    confirmOverwriteUnsavedTake:
      "Tienes una toma activa que aún no has confirmado como guardada. ¿Deseas reemplazarla por una nueva grabación?",
    newTakeBtn: "Preparar nueva toma",
    // Atajos de teclado
    shortcutsTitle: "Atajos de teclado",
    shortcutSpace: "Espacio: Iniciar / pausar desplazamiento del teleprompter",
    shortcutReset: "R: Reiniciar guion al inicio",
    shortcutSpeed: "Shift + ↑ / ↓: Subir o bajar velocidad de lectura",
    shortcutScroll: "↑ / ↓: Ajustar posición manual sin saltos",
    shortcutFont: "+ / -: Aumentar o reducir tamaño de texto",
    shortcutMirror: "M: Alternar espejo horizontal del texto",
    shortcutGuide: "G: Mostrar / ocultar guía de línea de lectura",
    shortcutFullscreen: "F: Pantalla completa · Esc: Salir / cancelar cuenta regresiva"
  },
  en: {
    appTitle: "LibreCue",
    appTagline: "Your words. Your voice. Your freedom.",
    navProjects: "Projects",
    navEditor: "Script Editor",
    navPrompter: "Teleprompter Only",
    navStudio: "Record",
    navReview: "Review Take",
    downloadOfflineHtml: "Download offline HTML",
    shortcutsBtn: "Shortcuts (?)",
    langLabel: "Language",
    storageIndexedDb: "Autosave active (IndexedDB)",
    storageLocalStorage: "Local save (localStorage)",
    storageMemoryOnly: "Memory mode (export JSON to keep changes)",
    storageQuotaWarn:
      "Local browser storage is nearly full. Download your take and export your projects to JSON.",
    unsavedTakeBadge: "Unsaved take pending",
    // Projects
    projectsHeading: "Local Projects",
    projectsSub:
      "Projects stay locally in your browser. Export to JSON or Markdown anytime to back up or share.",
    newBlankProject: "+ Blank project",
    fromTemplatesHeading: "Start from a template",
    useTemplateBtn: "Use template",
    importJsonBtn: "Import project (.json)",
    importTextMdBtn: "Import file (.md / .txt)",
    pasteFromAiBtn: "Paste script / AI",
    activeBadge: "Active",
    openEditorBtn: "Edit script",
    openPrompterBtn: "Open teleprompter",
    exportJsonBtn: "Export JSON",
    exportMdBtn: "Export Markdown",
    duplicateProjectBtn: "Duplicate",
    deleteProjectBtn: "Delete",
    confirmDeleteProject: "Delete this project? This action cannot be undone.",
    blocksCountLabel: "blocks",
    wordsCountLabel: "words",
    estDurationLabel: "Estimated duration",
    // Paste AI modal
    pasteModalTitle: "Paste script or AI assistant output",
    pasteModalDesc:
      "Paste plain text, Markdown with headings (## Scene), or an openprompter.project.v1 JSON payload. No MCP server or API keys required.",
    copyAiPromptBtn: "Copy suggested prompt for AI",
    aiPromptCopied: "AI prompt copied to clipboard.",
    pasteTextareaPlaceholder:
      "# Project Title\n\n## 1. Hook\n> Look directly at the camera lens\n\nHi everyone, welcome to this walkthrough...\n\n## 2. Core Demo\nHere is how the main workflow operates...",
    createFromPasteBtn: "Create project from text",
    cancelBtn: "Cancel",
    closeBtn: "Close",
    // Script Editor
    editorHeading: "Block-Based Script Editor",
    projectNameLabel: "Project name",
    projectDescLabel: "Optional description",
    wpmLabel: "Target speaking pace (words/min)",
    wpmDurationHint:
      "Calculates estimated script duration; adjust scroll speed in Teleprompter or Recording.",
    totalReadingTime: "Estimated total duration",
    addBlockBtn: "+ Add block",
    blockNameLabel: "Block name",
    blockNotesLabel: "Stage / camera cues (optional, not read aloud)",
    blockTextLabel: "Block text (separate paragraphs with a blank line)",
    blockTextPlaceholder: "Type the spoken lines you will read near the camera...",
    moveUpBtn: "↑ Up",
    moveDownBtn: "↓ Down",
    duplicateBlockBtn: "Duplicate",
    deleteBlockBtn: "Delete",
    goToPrompterBtn: "Open Teleprompter Only →",
    goToStudioBtn: "Set Up Recording →",
    // Teleprompter
    prompterStart: "▶ Start scroll",
    prompterPause: "⏸ Pause scroll",
    prompterReset: "↺ Reset to top",
    prompterFullscreen: "⛶ Fullscreen",
    prompterExitFullscreen: "Exit fullscreen",
    prompterSpeed: "Speed",
    prompterFontSize: "Font size",
    speedDecAria: "Decrease scroll speed",
    speedIncAria: "Increase scroll speed",
    fontDecAria: "Decrease font size (A−)",
    fontIncAria: "Increase font size (A+)",
    effectiveWpmSuffix: "WPM est.",
    studioReadingHeading: "Quick teleprompter reading settings",
    studioReadingSampleFallback: "This is how your script font size will appear near the camera.",
    prompterLineHeight: "Line height",
    prompterWidth: "Reading width",
    prompterCompactMode: "Compact reading (eye focus)",
    prompterGuidePos: "Guide height",
    prompterVerticalOffset: "Top text offset",
    prompterHorizontalAlign: "Horizontal position",
    alignLeft: "Left",
    alignCenter: "Center",
    alignRight: "Right",
    prompterHorizontalOffset: "Horizontal shift",
    previewShowLabel: "Show camera preview",
    previewHideBtn: "Hide preview",
    previewShowBtn: "Show preview",
    previewPosLabel: "Preview corner",
    posTopLeft: "Top left",
    posTopRight: "Top right",
    posBottomLeft: "Bottom left",
    posBottomRight: "Bottom right",
    hideAllControlsBtn: "Hide controls",
    showAllControlsBtn: "Show controls",
    exitImmersiveBtn: "← Editor",
    resetModeDefaultsBtn: "↺ Reset mode",
    layoutModeLabel: "Reading layout",
    layoutAuto: "Automatic",
    layoutStandard: "Standard",
    layoutNotebook: "Notebook",
    layoutMobile: "Mobile",
    layoutDesktop: "Desktop",
    layoutHardware: "Physical teleprompter",
    layoutSuggestedPrefix: "Suggested",
    layoutDescAuto:
      "Automatically picks the best reading layout for your screen size and orientation.",
    layoutDescStandard: "Classic top status bar with camera preview and reading area underneath.",
    layoutDescNotebook:
      "Places text flush with the top edge centered under a laptop camera, with floating side controls.",
    layoutDescMobile:
      "Optimized for phones and tablets in portrait or landscape, respecting safe areas.",
    layoutDescDesktop:
      "Adjustable horizontal and vertical reading position for external monitors and webcams.",
    layoutDescHardware:
      "Pure black high-contrast mirror view with hideable controls for beam-splitter glass.",
    showRecordingControlsBtn: "⚙ Reading controls ▲",
    hideRecordingControlsBtn: "⚙ Hide controls ▼",
    prompterContinuous: "Read all blocks continuously",
    prompterSingleBlock: "Read selected block only",
    prompterSelectBlock: "Current block",
    prompterMirrorH: "Text mirror (H)",
    prompterMirrorV: "Text mirror (V)",
    prompterGuide: "Reading eye-line guide",
    prompterShowTitles: "Show block titles",
    prompterShowNotes: "Show stage notes",
    mcpConnectedBadge: "MCP connected (127.0.0.1)",
    mcpReconnectingBadge: "Reconnecting MCP…",
    mcpDisconnectedBadge: "MCP disconnected",
    mcpPendingSyncBadge: "Pending sync changes",
    mcpConflictBadge: "Version conflict",
    mcpReconnectBtn: "↻ Reconnect",
    mcpPairBtn: "🔗 Pair MCP",
    mcpDisconnectRevokeBtn: "✕ Disconnect",
    mcpDisconnectConfirm:
      "Disconnect and revoke this MCP session? You can continue using LibreCue locally and re-pair anytime.",
    mcpPairPrompt:
      "Paste the pairing URL (#pairCode=...) or run open_teleprompter from your MCP assistant:",
    mcpPairFailedToast:
      "Could not validate pairing code. Run open_teleprompter from your assistant to generate a fresh link.",
    mcpRecordingHoldTitle:
      "External MCP change held back to protect your on-screen text during recording.",
    mcpConflictHoldTitle:
      "Simultaneous edit conflict detected with MCP. Your local work is intact — choose how to resolve.",
    mcpAcceptRemoteBtn: "Apply MCP version",
    mcpKeepLocalBtn: "Keep my version",
    mcpForkAndAcceptBtn: "Save local copy & apply MCP",
    wakeLockActive: "Screen awake (Wake Lock)",
    eyeLineHint: "Camera-level reading zone",
    emptyBlockPlaceholder: "(This block has no text yet. Add lines in “Script Editor”.)",
    // Recording Studio
    studioSetupHeading: "Recording Setup",
    studioModeLabel: "Capture mode",
    modeVideoAudio: "Camera + microphone",
    modeAudioOnly: "Audio only (microphone)",
    modeVideoSilent: "Camera only (no audio)",
    modeScreenCam: "Screen + camera + microphone",
    modeScreenMic: "Screen + microphone",
    modeScreenOnly: "Screen only",
    captureSystemAudioLabel: "Include system or tab audio (when supported by browser)",
    enableScreenDevicesBtn: "Select screen & enable devices",
    diagDisplaySurface: "Actual display surface",
    diagOverlayCamera: "Actual floating camera",
    diagSystemAudio: "System audio",
    diagSystemAudioCaptured: "Captured",
    diagSystemAudioUnavailable: "Requested, not provided by selected source or browser",
    diagBackgroundFpsNote:
      "Note: when this tab runs in the background during a demo, browsers may throttle canvas FPS below the requested target.",
    errDisplayMediaUnsupported:
      "Screen capture (getDisplayMedia) is not supported in this browser or device. Use a desktop browser over HTTPS/localhost or switch to camera/audio capture.",
    cameraDeviceLabel: "Camera",
    micDeviceLabel: "Microphone",
    defaultDeviceOption: "System default device",
    refreshDevicesBtn: "↻ Refresh devices",
    aspectLabel: "Aspect ratio",
    aspect16x9: "16:9 · Landscape",
    aspect9x16: "9:16 · Vertical (Mobile/Reels)",
    aspect4x3: "4:3 · Classic",
    aspect3x4: "3:4 · Portrait",
    aspect1x1: "1:1 · Square",
    aspect21x9: "21:9 · Widescreen",
    aspectCustom: "Custom",
    customWidthLabel: "Width ratio",
    customHeightLabel: "Height ratio",
    qualityLabel: "Base resolution",
    fpsLabel: "Frame rate (FPS)",
    cameraMirrorLabel: "Mirror camera in local preview (visual only)",
    cameraMirrorRecordLabel: "Mirror camera in recorded video file",
    previewExactRecordedToggle: "Preview exact recorded mirror orientation",
    floatingCamSectionHeading: "Configurable Floating Camera (D2)",
    floatingCamVisibleLabel: "Show floating camera in recording",
    floatingCamHideQuickBtn: "📷 Hide camera",
    floatingCamShowQuickBtn: "📷 Show camera",
    floatingCamShapeLabel: "Shape",
    floatingCamShapeCircle: "Circular (bubble)",
    floatingCamShapeRect: "Rounded rectangle",
    floatingCamCornerLabel: "Corner",
    floatingCamSizeLabel: "Size",
    floatingCamSizeSmall: "Small (15%)",
    floatingCamSizeMedium: "Medium (22% · default)",
    floatingCamSizeLarge: "Large (32%)",
    floatingCamSizeCustom: "Custom",
    floatingCamCustomScaleLabel: "Custom scale (%)",
    floatingCamMarginLabel: "Edge margin (%)",
    floatingCamResetBtn: "↺ Reset default bubble",
    // D3 — Floating teleprompter for software demos
    openFloatingPrompterBtn: "⧉ Floating teleprompter",
    closeFloatingPrompterBtn: "✕ Close floating",
    floatingVenueDocPip: "Document PiP",
    floatingVenuePopup: "Compact window",
    floatingSnapCameraTitle: "Snap top-center near camera",
    floatingDocPipDragHint: "Drag this window right under your physical camera",
    monitorCapturePipWarning:
      "Demo notice: When capturing your entire screen (monitor/desktop), the floating teleprompter will appear in the recording. To keep it out of your video, share a specific Window or Browser Tab, or place it on a second monitor.",
    windowCapturePipSafeNote:
      "Capturing a specific window or tab: the floating teleprompter stays excluded from your recorded video.",
    floatingMonitorWarningShort:
      "⚠ Entire-screen capture active: this floating teleprompter may appear in your recording (share a Window/Tab to hide it).",
    floatingPrompterBlockedToast:
      "Your browser blocked the floating window. Allow pop-ups for LibreCue or use Notebook Mode.",
    floatingActiveInMainBanner:
      "Floating teleprompter active and synchronized with the main reading engine.",
    finalCompositionHeading: "Final Composition Preview & Diagnostics",
    autoScrollOnRecordLabel: "Auto-start teleprompter when recording begins",
    countdownLabel: "Countdown",
    countdownOff: "No countdown (0 s)",
    enableDevicesBtn: "Enable camera / microphone",
    releaseDevicesBtn: "Release devices",
    prepareRecordBtn: "Prepare recording",
    rehearsalModeBadge: "REHEARSAL MODE",
    rehearsalShortBadge: "REHEARSAL",
    exitRehearsalBtn: "← Studio setup",
    recordFromCurrentPosLabel: "From current position",
    startRecordBtn: "● Start recording",
    startRecordShortBtn: "● Record",
    stopRecordBtn: "■ Stop recording",
    cancelCountdownBtn: "✕ Cancel countdown",
    micActivityLabel: "Microphone level",
    micSilentHint: "Speak to verify audio input",
    // Diagnostics
    diagHeading: "Honest Capture Diagnostics",
    diagRequested: "Requested",
    diagActualSensor: "Actual physical sensor",
    diagEffectiveOutput: "Effective output",
    diagPendingActivation: "Enable devices to inspect actual sensor capabilities.",
    diagAudioOnlyMode: "Audio-only mode active (camera turned off and released).",
    diagUpscaleWarning:
      "Technical note: The physical camera sensor delivers lower resolution than requested. Output is cropped/scaled to target dimensions without adding extra optical detail.",
    diagCropInfo: "Distortion-free center crop active.",
    diagNativeInfo: "Direct native sensor aspect capture.",
    // Errors & file://
    fileProtocolNoticeTitle: "Running from a local file (file://)",
    fileProtocolNoticeBody:
      "Teleprompter reading, editing, and JSON/Markdown import-export work 100% offline. If your browser restricts camera or storage on file://, use desktop Chrome/Edge, start a local 127.0.0.1 server, or use Teleprompter Only mode.",
    errPermissionDenied:
      "Camera or microphone permission was denied. Check the permission icon in your browser address bar, or continue in “Teleprompter Only” mode.",
    errDeviceNotFound:
      "No matching camera or microphone was found. Connect a device or switch capture mode.",
    errDeviceBusy:
      "Your camera or microphone is currently locked by another app (e.g. Zoom, Meet, or OBS). Close it and try again.",
    errInsecureContext:
      "This browser blocks camera and microphone capture in non-secure contexts (such as file:// or content://). “Teleprompter Only” remains 100% functional; to record, open the web app via HTTPS or http://127.0.0.1.",
    errGenericMedia: "Could not initialize media capture:",
    // Active recording & Take review
    recordingInCountdown: "Starting recording in",
    recordingActiveLabel: "RECORDING",
    reviewHeading: "Active Take Review",
    reviewEmpty:
      "No active take in this session yet. Enable your devices in “Record” whenever you are ready to capture audio or video.",
    recoveredPlayableBanner:
      "An interrupted recording from your previous session was recovered and verified playable. Download it before starting a new take.",
    recoveredCorruptBanner:
      "Interrupted recording fragments were found, but the media container is incomplete and cannot be played directly by the browser. You may download the raw data for external repair or discard it.",
    downloadTakeBtn: "⬇ Download recording file",
    downloadTriggeredHint:
      "Browser download triggered. Once you confirm the file is saved on your device, mark it as saved below.",
    confirmSavedBtn: "✓ Confirm I saved this file",
    savedConfirmedBadge: "Save confirmed by user",
    discardTakeBtn: "Discard take",
    confirmDiscardTake:
      "Permanently discard this take? If you have not saved it to disk, it cannot be recovered.",
    confirmOverwriteUnsavedTake:
      "You have an active take that has not been confirmed saved yet. Replace it with a new recording?",
    newTakeBtn: "Set up new take",
    // Shortcuts
    shortcutsTitle: "Keyboard Shortcuts",
    shortcutSpace: "Space: Start / pause teleprompter scroll",
    shortcutReset: "R: Reset script to top",
    shortcutSpeed: "Shift + ↑ / ↓: Increase or decrease scroll speed",
    shortcutScroll: "↑ / ↓: Nudge scroll position smoothly without jumps",
    shortcutFont: "+ / -: Increase or decrease font size",
    shortcutMirror: "M: Toggle horizontal text mirror",
    shortcutGuide: "G: Toggle reading eye-line guide",
    shortcutFullscreen: "F: Toggle fullscreen · Esc: Exit / cancel countdown"
  }
} as const;

export type UiStringKey = keyof (typeof UI_STRINGS)["es"];

export function t(locale: SupportedLocale, key: UiStringKey): string {
  return UI_STRINGS[locale][key];
}

export function buildSuggestedAiPrompt(locale: SupportedLocale): string {
  if (locale === "en") {
    return `Write a natural spoken teleprompter script formatted in Markdown with frontmatter so I can paste it directly into LibreCue:

---
title: "My Presentation Title"
locale: en
wpm: 135
layout: notebook
mode: video
aspect: 16:9
quality: 1080
fps: 30
speed: 28
font_size: 32
width: 44
guide: 2
---

# My Presentation Title

## 1. Hook & Context
> Friendly tone, look directly at the camera lens

Write short conversational sentences (12-20 words each) separated by blank lines.

## 2. Main Walkthrough
> Show key points clearly

Continue with natural spoken blocks...`;
  }

  return `Redacta un guion hablado natural para teleprompter en formato Markdown con encabezado para pegarlo directamente en LibreCue:

---
title: "Título de mi presentación"
locale: es
wpm: 135
layout: notebook
mode: video
aspect: 16:9
quality: 1080
fps: 30
speed: 28
font_size: 32
width: 44
guide: 2
---

# Título de mi presentación

## 1. Apertura y contexto
> Tono cercano, mirar directo a la lente de la cámara

Escribe frases breves y conversacionales (12 a 20 palabras) separadas por líneas en blanco.

## 2. Desarrollo principal
> Explicar la idea paso a paso

Continúa con bloques naturales para leer en voz alta...`;
}
