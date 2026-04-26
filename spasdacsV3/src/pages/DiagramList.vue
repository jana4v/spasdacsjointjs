<template>
  <div class="admin-page">
    <header class="admin-header">
      <div class="header-inner">
        <div class="brand">
          <span class="brand-icon">◇</span>
          <h1 class="brand-title">SPASDACS</h1>
          <span class="brand-tagline">Spacecraft Visual Display and Commanding Software</span>
        </div>
        <div class="header-actions">
          <label class="header-import">
            <input type="file" accept=".json" @change="handleImport" class="import-input" />
            <span>Import</span>
          </label>
          <button @click="createNewDiagram" class="btn-create">
            <span class="btn-create-icon">+</span>
            Create diagram
          </button>
        </div>
      </div>
    </header>

    <main class="admin-main">
      <div v-if="diagrams.length === 0" class="empty-state">
        <div class="empty-icon">◈</div>
        <h2>No diagrams yet</h2>
        <p>Create your first SPASDACS diagram to get started.</p>
        <button @click="createNewDiagram" class="btn-create btn-create--center">
          <span class="btn-create-icon">+</span>
          Create diagram
        </button>
      </div>

      <div v-else class="content-full">
        <div class="section-head">
          <h2 class="section-title">Diagrams</h2>
        </div>
        <div class="card-grid">
          <article v-for="diagram in diagrams" :key="diagram.id" class="card">
            <div class="card-inner">
              <div class="card-head">
                <h3 class="card-title">{{ diagram.name }}</h3>
                <button
                  @click="deleteDiagram(diagram.id)"
                  class="card-delete"
                  title="Delete diagram"
                  aria-label="Delete"
                >
                  ×
                </button>
              </div>
              <p v-if="diagram.description" class="card-desc">
                {{ diagram.description }}
              </p>
              <div class="card-meta">
                <span>Updated {{ formatDate(diagram.updatedAt) }}</span>
              </div>
              <div class="card-actions">
                <button @click="viewDiagram(diagram.id)" class="card-btn card-btn--view">View</button>
                <button @click="editDiagram(diagram.id)" class="card-btn card-btn--edit">Edit</button>
                <button @click="exportDiagram(diagram)" class="card-btn card-btn--export" title="Export as JSON">Export</button>
              </div>
            </div>
          </article>
        </div>
        <div class="import-wrap">
          <label class="import-btn">
            <input type="file" accept=".json" @change="handleImport" class="import-input" />
            <span class="import-label">Import diagram</span>
          </label>
        </div>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import {
  listDiagrams, loadDiagram, createDiagram, deleteDiagram as apiDeleteDiagram,
  type DiagramData, type DiagramMeta,
} from '../services/diagramStorage';

const router = useRouter();
const diagrams = ref<(DiagramData | DiagramMeta)[]>([]);

onMounted(() => {
  loadDiagrams();
});

async function loadDiagrams() {
  diagrams.value = await listDiagrams();
}

async function createNewDiagram() {
  const doc = await createDiagram({ name: 'Untitled Diagram' });
  router.push(`/editor/${doc.id}`);
}

function editDiagram(id: string) {
  router.push(`/editor/${id}`);
}

function viewDiagram(id: string) {
  router.push(`/viewer/${id}`);
}

/** Current date/time as DDMMYYYYHHMM (24-hour) — used as delete confirmation password. */
function getCurrentDeletePassword(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(d.getDate());
  const month = pad(d.getMonth() + 1);
  const year = d.getFullYear();
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  return `${day}${month}${year}${hours}${minutes}`;
}

async function deleteDiagram(id: string) {
  const expected = getCurrentDeletePassword();
  const entered = prompt('Enter password to confirm delete:');
  if (entered === null) return; // cancelled
  const trimmed = entered.trim();
  if (trimmed !== expected) {
    alert('Incorrect.');
    return;
  }
  await apiDeleteDiagram(id);
  loadDiagrams();
}

async function exportDiagram(diagram: DiagramData | DiagramMeta) {
  const full = await loadDiagram(diagram.id);
  const toExport = full ?? diagram;
  const json = JSON.stringify(toExport, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${diagram.name.replace(/\s+/g, '_')}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function handleImport(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (e) => {
    const content = e.target?.result as string;
    let imported: DiagramData | null = null;
    try {
      const parsed = JSON.parse(content) as DiagramData;
      if (parsed?.name) {
        imported = await createDiagram({ name: parsed.name, graphJson: parsed.graphJson });
      }
    } catch { imported = null; }
    if (imported) {
      alert(`Successfully imported: ${imported.name}`);
      loadDiagrams();
    } else {
      alert('Failed to import diagram. Invalid format.');
    }
  };
  reader.readAsText(file);
  input.value = '';
}

function formatDate(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleDateString() + ' ' + date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}
</script>

<style scoped>
.admin-page {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: #0f1419;
  color: #e6edf3;
}

/* ── Top bar (full width) ──────────────────────────────────────────────── */
.admin-header {
  flex-shrink: 0;
  width: 100%;
  padding: 0 1.5rem;
  background: linear-gradient(180deg, #161b22 0%, #0f1419 100%);
  border-bottom: 1px solid rgba(110, 118, 129, 0.3);
}

.header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 64px;
  gap: 1rem;
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.brand-icon {
  font-size: 1.85rem;
  color: rgba(74, 158, 255, 0.9);
}

.brand-title {
  margin: 0;
  font-size: 1.75rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #fff;
}

.brand-tagline {
  font-size: 1rem;
  color: rgba(230, 237, 243, 0.78);
  letter-spacing: 0.02em;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.header-import {
  display: inline-flex;
  align-items: center;
  padding: 0.5rem 1rem;
  background: rgba(139, 148, 158, 0.25);
  color: #e6edf3;
  border: 1px solid rgba(139, 148, 158, 0.5);
  border-radius: 8px;
  font-size: 1.05rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}

.header-import:hover {
  background: rgba(139, 148, 158, 0.4);
  border-color: rgba(74, 158, 255, 0.5);
}

.btn-create {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.6rem 1.25rem;
  background: linear-gradient(135deg, #32657b 0%, #2a5266 100%);
  color: #fff;
  border: 1px solid rgba(74, 158, 255, 0.35);
  border-radius: 8px;
  font-size: 1.1rem;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.2s;
}

.btn-create:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 20px rgba(50, 101, 123, 0.35);
}

.btn-create-icon {
  font-size: 1.4rem;
  font-weight: 300;
  line-height: 1;
}

.btn-create--center {
  margin-top: 1.5rem;
}

/* ── Main (full width, fills remaining height) ───────────────────────────── */
.admin-main {
  flex: 1;
  width: 100%;
  overflow: auto;
  padding: 1.5rem 2rem 2.5rem;
}

.content-full {
  width: 100%;
  max-width: none;
}

.section-head {
  margin-bottom: 1.5rem;
}

.section-title {
  margin: 0;
  font-size: 1.45rem;
  font-weight: 600;
  color: #f0f6fc;
  letter-spacing: 0.02em;
}

/* ── Card grid: larger cards, full-width layout ─────────────────────────── */
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(380px, 1fr));
  gap: 1.5rem;
}

.card {
  background: rgba(28, 33, 40, 0.85);
  border: 1px solid rgba(139, 148, 158, 0.35);
  border-radius: 14px;
  overflow: hidden;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.card:hover {
  border-color: rgba(74, 158, 255, 0.35);
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3);
}

.card-inner {
  padding: 2rem;
}

.card-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  margin-bottom: 0.75rem;
}

.card-title {
  margin: 0;
  font-size: 1.55rem;
  font-weight: 600;
  color: #f0f6fc;
  line-height: 1.35;
  flex: 1;
  min-width: 0;
}

.card-delete {
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(139, 148, 158, 0.2);
  border: 1px solid rgba(139, 148, 158, 0.4);
  border-radius: 8px;
  color: #adbac7;
  font-size: 1.85rem;
  line-height: 1;
  cursor: pointer;
  transition: color 0.15s, background 0.15s, border-color 0.15s;
}

.card-delete:hover {
  color: #fff;
  background: rgba(248, 81, 73, 0.35);
  border-color: rgba(248, 81, 73, 0.5);
}

.card-desc {
  margin: 0.75rem 0 0;
  font-size: 1.15rem;
  color: #c9d1d9;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.card-meta {
  margin-top: 1.25rem;
  padding-top: 1.25rem;
  border-top: 1px solid rgba(139, 148, 158, 0.35);
  font-size: 1.05rem;
  color: #adbac7;
}

.card-actions {
  display: flex;
  gap: 0.75rem;
  margin-top: 1.25rem;
}

.card-btn {
  flex: 1;
  padding: 0.7rem 1rem;
  border-radius: 10px;
  font-size: 1.1rem;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
  border: 1px solid transparent;
}

.card-btn--view {
  background: rgba(74, 158, 255, 0.18);
  color: #74d7ff;
  border-color: rgba(74, 158, 255, 0.35);
}

.card-btn--view:hover {
  background: rgba(74, 158, 255, 0.28);
}

.card-btn--edit {
  background: rgba(139, 148, 158, 0.3);
  color: #e6edf3;
  border-color: rgba(139, 148, 158, 0.5);
}

.card-btn--edit:hover {
  background: rgba(139, 148, 158, 0.45);
  border-color: rgba(139, 148, 158, 0.6);
}

.card-btn--export {
  background: rgba(139, 148, 158, 0.2);
  color: #c9d1d9;
  border-color: rgba(139, 148, 158, 0.5);
}

.card-btn--export:hover {
  background: rgba(139, 148, 158, 0.35);
  color: #e6edf3;
  border-color: rgba(139, 148, 158, 0.6);
}

/* ── Empty state ────────────────────────────────────────────────────────── */
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 60vh;
  padding: 3rem 2rem;
  text-align: center;
}

.empty-icon {
  font-size: 5.5rem;
  color: rgba(74, 158, 255, 0.3);
  margin-bottom: 1.25rem;
}

.empty-state h2 {
  margin: 0 0 0.5rem;
  font-size: 2rem;
  font-weight: 600;
  color: #f0f6fc;
}

.empty-state p {
  margin: 0;
  color: #adbac7;
  font-size: 1.2rem;
}

/* ── Import ────────────────────────────────────────────────────────────── */
.import-wrap {
  text-align: center;
  padding: 2.5rem 0 0;
  border-top: 1px solid rgba(139, 148, 158, 0.4);
  margin-top: 2.5rem;
}

.import-btn {
  display: inline-flex;
  align-items: center;
  padding: 0.75rem 1.5rem;
  background: rgba(139, 148, 158, 0.25);
  color: #e6edf3;
  border: 1px dashed rgba(139, 148, 158, 0.55);
  border-radius: 10px;
  font-size: 1.1rem;
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s;
}

.import-btn:hover {
  background: rgba(139, 148, 158, 0.4);
  border-color: rgba(74, 158, 255, 0.55);
}

.import-input {
  position: absolute;
  width: 0;
  height: 0;
  opacity: 0;
  pointer-events: none;
}

.import-label {
  pointer-events: none;
}
</style>
