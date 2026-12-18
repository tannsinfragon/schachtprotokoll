// Gemeinsamer Zustand der Oberfläche. Alle Module lesen und ändern dieses eine Objekt.
export const state = {
    projects: [], projectTrash: [], records: [], trash: [], trashRetention: {}, currentProject: null, current: null,
    currentStep: 1, selected: new Set(), moveIds: [], createAfterProjectSave: false,
    autosaveTimer: null, dirty: false, saving: null, recordConflict: false, sketch: null, photoUrls: [],
    cameraStream: null, cameraShots: [], capturing: false, previewBlob: null, previewUrl: null, previewFilename: '', filteredRecords: [], toastTimer: null,
    confirmResolve: null, backups: {}, backupChanges: new Map(), view: null, routing: false, toastAction: null, viewerIndex: 0,
    transfer: null, importPurpose: 'restore'
};
