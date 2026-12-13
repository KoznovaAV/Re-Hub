import TablePager, { useTablePage } from '../components/TablePager.js';
import UiIcon from '../components/UiIcon.js';
import {buildErrorsCsv, buildMissingClientsCsv, missingClients, importErrorCell, importErrorHelp} from "../composables/import-errors.mjs";
import {upload,reloadWorkspace,actorIDs,request} from "../composables/live-api.js";
import { computed, defineComponent, ref } from "vue";
import { importClients, importSlice, confirmClients, confirmSlice } from "../mock/api.js";
import { TODAY, formatDate, periodLabel, store, users, accountDetails, periods } from "../mock/data.js";
import { pushToast } from "../composables/useToast.js";
import UiCard from "../components/UiCard.js";
import UiBadge from "../components/UiBadge.js";
import UiButton from "../components/UiButton.js";
import UiStat from "../components/UiStat.js";
import UiTabs from "../components/UiTabs.js";
import UiEmpty from "../components/UiEmpty.js";
import ImportMapping from "./ImportMapping.js";
import { emptyLayout, mappedImportContext } from "../composables/import-mapping.mjs";

export default defineComponent({
  name: "ImportView",
  components: { TablePager, UiIcon, UiCard, UiBadge, UiButton, UiStat, UiTabs, UiEmpty, ImportMapping },
  props: { actor: { type: String, required: true } },
  emits: ["navigate", "open-client"],
  setup(props, { emit }) {
    const tab = ref("clients");
 const pendingFile=ref(null),snapshotDate=ref(TODAY),contextText=ref(""),live=store.live;
    const useMapping = ref(false);
    const layout = ref(emptyLayout());
    const profileKey = kind => "rehub.import-layout.v1." + kind;
    function savedLayout(kind) {
      try {
        const profile = JSON.parse(localStorage.getItem(profileKey(kind)));
        if (profile) mappedImportContext(kind, profile);
        return profile;
      } catch {
        return null;
      }
    }
    const saved = ref(savedLayout(tab.value));
    const settings = computed(() => {
      try {
        return { context: useMapping.value ? mappedImportContext(tab.value, layout.value) : contextText.value,
          date: snapshotDate.value, kind: tab.value };
      } catch (error) {
        return { error: error.message };
      }
    });
    function saveLayout() {
      if (settings.value.error) {
        pushToast("Проверьте формат", settings.value.error, "error");
        return;
      }
      try {
        localStorage.setItem(profileKey(tab.value), JSON.stringify(layout.value));
        saved.value = { ...layout.value };
        pushToast("Формат сохранён", "Его можно загрузить при следующем импорте.");
      } catch {
        pushToast("Формат не сохранён", "Хранилище браузера недоступно.", "error");
      }
    }
    function loadLayout() {
      if (saved.value) layout.value = { ...saved.value };
    }
    const checkedSettings = ref(null);
    const currentPreview = computed(() => !live || JSON.stringify(checkedSettings.value) === JSON.stringify(settings.value));
    const step = ref("idle");
    const result = ref(null);
    const fileError = ref("");
    let fileRequest = 0;
    const doneSummary = ref(null);
    const loading = ref(false);
    const newPeriods = computed(() => (result.value?.new_periods ?? []).map(periodLabel).join(", "));
    const previewRows = computed(() => result.value?.rows ?? []);
    const errorRows = computed(() => result.value?.errors ?? []);
    const unmatched = computed(() => tab.value === "slice" ? missingClients(errorRows.value) : []);
    const { visible:visibleRows, page:rowPage, pages:rowPages, size } = useTablePage(previewRows,result);
    const { visible:visibleErrors, page:errorPage, pages:errorPages } = useTablePage(errorRows,result);
    const dragOver = ref(false);
    const fileInput = ref(null);
    const isAdmin = computed(() => accountDetails(props.actor)?.role === "admin");
    const acceptPartial = ref(false);
    const importHistory = ref(null);
    const historyError = ref('');
    const historyBusy = ref(false);
    const historyPage = ref(1);
    const historySize = 20;
    async function loadHistory(page = 1) {
      if (historyBusy.value) return;
      historyBusy.value = true;
      historyError.value = '';
      try {
        importHistory.value = await request('/imports?limit=' + historySize + '&offset=' + (page - 1) * historySize);
        historyPage.value = page;
      } catch (error) {
        historyError.value = error.message;
      } finally {
        historyBusy.value = false;
      }
    }
    const canConfirm = computed(() => (!result.value?.errors.length || acceptPartial.value) && step.value === "preview" && result.value && !result.value.fatal && currentPreview.value && (!live || result.value.rows.length > 0) && !loading.value);

    const tabs = [
      { value: "clients", label: "Клиенты" },
      { value: "slice", label: "Срез" },
    ];

    const demos = computed(() =>
      tab.value === "clients"
        ? [
            { kind: "success", title: "Клиенты без ошибок", text: "3 новых, 2 обновления, 0 ошибок" },
            { kind: "duplicate", title: "Дубль кода КЦР", text: "Корректные строки можно принять отдельно" },
          ]
        : [
            { kind: "success", title: "Срез без ошибок", text: "4 строки приняты" },
            { kind: "errors", title: "Неизвестный код и #N/A", text: "2 ошибки, можно скачать список" },
            { kind: "missing-total", title: "Без поля «Всего»", text: "Значение унаследовано из прошлого среза" },
            { kind: "missing-client", title: "Клиента нет в срезе", text: "Клиент сохранится с пометкой" },
          ],
    );

    function switchTab(value) {
      if (loading.value || tab.value === value) return;
      tab.value = value;
      reset();
      useMapping.value = false;
      layout.value = emptyLayout();
      saved.value = savedLayout(value);
      contextText.value = "";
    }

    async function run(kind) {
      step.value = "loading";
      result.value = null;
      acceptPartial.value = false;
      doneSummary.value = null;
      const data = tab.value === "clients" ? await importClients(kind) : await importSlice(kind);
      result.value = data;
      step.value = data.fatal ? "error" : "preview";
    }

    async function onFile(file) {
      if (!file) return;
      if (live) {
        const requestId = ++fileRequest;
        pendingFile.value = file;
        result.value = null;
        doneSummary.value = null;
        fileError.value = "";
        step.value = "loading";
        acceptPartial.value = false;
        checkedSettings.value = null;
        const config = settings.value;
        if (config.error) {
          fileError.value = config.error;
          step.value = "idle";
          return;
        }
        try {
          const data = await upload(file, config.kind, { preview:true, date:config.date, context:config.context });
          if (requestId !== fileRequest) return;
          result.value = { ...data, fileName:file.name, errors:data.errors ?? [] };
          checkedSettings.value = config;
          step.value = "preview";
        } catch (error) {
          if (requestId !== fileRequest) return;
          fileError.value = error.message;
          step.value = "idle";
        }
        return;
      }
      const name = file.name.toLowerCase();
      let kind = "success";
      if (tab.value === "clients" && name.includes("duplicate")) kind = "duplicate";
      if (tab.value === "slice") {
        if (name.includes("error") || name.includes("n/a")) kind = "errors";
        else if (name.includes("total")) kind = "missing-total";
        else if (name.includes("missing")) kind = "missing-client";
      }
      await run(kind);
      if (result.value) result.value.fileName = file.name;
    }

    function pickFile() {
      fileInput.value?.click();
    }

    function onDrop(event) {
      dragOver.value = false;
      const file = event.dataTransfer?.files?.[0];
      onFile(file);
    }

    async function confirm() {
      if (!canConfirm.value) return;
      loading.value = true;
      if (store.live) {
        try {
          const { kind, date, context } = checkedSettings.value;
          const { data } = await upload(pendingFile.value, kind, {
            date, context, acceptPartial: acceptPartial.value, previewToken: result.value.preview_token,
          });
          const counters = data.counters;
          result.value.errors = data.errors ?? [];
          result.value.importId = data.import_id;
          doneSummary.value = {
            created: counters.created, updated: counters.updated,
            accepted: counters.rows_ok, errors: counters.rows_errors,
          };
          step.value = "done";
          if (importHistory.value) void loadHistory();
          pushToast("Импорт завершён", `Принято строк: ${counters.rows_ok}. Ошибок: ${counters.rows_errors}.`);
          try {
            await reloadWorkspace();
          } catch (error) {
            pushToast("Данные сохранены. Список не обновился", "Перезагрузите страницу. Повторно загружать файл не нужно.", "warning");
          }
        } catch (error) {
          if (error.code === "PREVIEW_STALE") {
            checkedSettings.value = null;
            acceptPartial.value = false;
          }
          pushToast("Не удалось подтвердить импорт", error.message, "error");
        } finally {
          loading.value = false;
        }
        return;
      }
      const response =
        tab.value === "clients" ? await confirmClients(result.value) : await confirmSlice(result.value);
      loading.value = false;
      if (!response.ok) {
        pushToast("Импорт не выполнен", response.message, "error");
        return;
      }
      doneSummary.value = response;
      step.value = "done";
      if (tab.value === "clients") {
        pushToast("Клиенты импортированы", `Создано: ${response.created}, обновлено: ${response.updated}.`);
      } else {
        pushToast("Срез импортирован", `Принято строк: ${response.accepted}, ошибок: ${response.errors}.`);
      }
    }

    function reset() {
      if (loading.value) return;
      ++fileRequest;
      pendingFile.value = null;
      checkedSettings.value = null;
      fileError.value = "";
      step.value = "idle";
      result.value = null;
      acceptPartial.value = false;
      doneSummary.value = null;
      if (fileInput.value) fileInput.value.value = "";
    }

    async function downloadErrors(importId = result.value?.importId) {
      if (store.live && importId) {
        try {
          const actor = store.actor;
          const response = await fetch(`/api/v1/imports/${encodeURIComponent(importId)}/errors.csv`, {
            headers: store.session ? {} : {
              "X-Role": users[actor]?.role ?? "operator",
              "X-User-Id": actorIDs[actor],
            },
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = `errors-${importId}.csv`;
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          pushToast("Список ошибок скачан", "CSV загружен с сервера из БД.");
          return;
        } catch (error) {
          pushToast("Не удалось скачать CSV с сервера", error.message, "error");
          return;
        }
      }
      const errors = result.value?.errors ?? [];
      saveCsv(buildErrorsCsv(errors), "errors-" + (result.value?.fileName ?? "import") + ".csv");
      pushToast("Список ошибок скачан", "CSV с проблемными строками сохранён.");
    }

    function downloadUnmatched() {
      saveCsv(buildMissingClientsCsv(unmatched.value), "rehub-unmatched-clients.csv");
    }

    function saveCsv(csv, filename) {
      const blob = new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return {
      visibleRows, rowPage, rowPages, visibleErrors, errorPage, errorPages, size,
      fileError, importErrorCell, importErrorHelp, unmatched, downloadUnmatched,
      tab,live,store,snapshotDate,contextText,useMapping,layout,periods,saved,saveLayout,loadLayout,pendingFile,currentPreview,settings,newPeriods,
      step,
      result,
      doneSummary,
      loading,
      dragOver,
      fileInput,
      isAdmin,
      canConfirm, acceptPartial,
      tabs,
      demos,
      switchTab,
      run,
      onFile,
      pickFile,
      onDrop,
      confirm,
      reset,
      downloadErrors,
      importHistory, historyError, historyBusy, historyPage, historySize, loadHistory, periodLabel,
      formatDate,
      TODAY,
      emit,
    };
  },
  template: `
    <div class="page">
      <div class="page__header">
        <div class="page__header-copy">
          <h1>Импорт данных</h1>
          <p class="page__subtitle">Загрузите клиентов или срез. Сначала предпросмотр, затем подтверждение.</p>
        </div>
        <div class="row">
          <UiBadge tone="accent" dot>Администратор</UiBadge>
          <UiButton variant="secondary" @click="$emit('navigate', 'clients')">К клиентам</UiButton>
        </div>
      </div>

      <div v-if="!isAdmin" class="callout callout--warning section">
        <div class="callout__icon">!</div>
        <div>Импорт доступен только администратору. Переключите пользователя в правом верхнем углу.</div>
      </div>

      <template v-else>
       <div v-if="live" class="card section stack">
        <p>Загрузите XLSX: сначала проверка и предпросмотр, затем сохранение. Ошибочные строки можно скачать.</p>
        <label v-if="tab==='slice'" class="field">Дата среза<input v-model="snapshotDate" type="date" class="input" /></label>
        <details><summary>Настройка формата файла</summary>
          <div class="stack import-mapping">
            <label class="row"><input v-model="useMapping" type="checkbox"> Указать свой формат Excel</label>
            <ImportMapping v-if="useMapping" v-model:layout="layout" :kind="tab" :periods="periods" :saved="!!saved" @save="saveLayout" @load="loadLayout" />
            <details v-else><summary>Настройки JSON</summary><textarea v-model="contextText" class="textarea" aria-label="Настройки JSON"></textarea></details>
          </div>
        </details>
        <div v-if="pendingFile && (step==='idle' || (step==='preview' && !currentPreview))" class="row row--wrap">
          <span class="small muted">{{ settings.error || 'Проверьте файл с текущими настройками.' }}</span>
          <UiButton size="sm" :disabled="!!settings.error || loading" @click="onFile(pendingFile)">Перепроверить файл</UiButton>
        </div>
       </div>
        <div class="row row--between section">
          <UiTabs :model-value="tab" :tabs="tabs" group="import" label="Тип файла" @update:model-value="switchTab" />
          <span class="small muted">{{ useMapping ? "Свой формат XLSX" : "Стандартный формат XLSX" }}</span>
        </div>

        <div id="import-panel" class="grid grid--sidebar section" role="tabpanel" :aria-labelledby="'import-tab-' + tab" tabindex="0">
          <div class="stack stack--lg">
            <UiCard v-if="step === 'idle'" title="Загрузка файла" subtitle="Перетащите файл или выберите на диске">
              <div v-if="fileError" class="callout callout--danger section" role="alert">
                <div><strong>Не удалось проверить файл</strong><p>{{fileError}}</p></div>
              </div>
              <div
                :class="['dropzone', dragOver ? 'is-over' : '']"
                @dragover.prevent="dragOver = true"
                @dragleave.prevent="dragOver = false"
                @drop.prevent="onDrop"
              >
                <div class="dropzone__icon"><UiIcon name="import"/></div>
                <div class="dropzone__title">Перетащите XLSX сюда</div>
                <div class="dropzone__text">{{ live ? "Файл будет проверен перед сохранением." : "Демонстрация на подготовленных данных. Изменения сбрасываются при перезагрузке." }}</div>
                <div class="row dropzone__actions">
                  <UiButton variant="primary" @click="pickFile">Выбрать файл</UiButton>
                  <input ref="fileInput" class="sr-only" type="file" accept=".xlsx" @change="onFile($event.target.files[0])" />
                </div>
              </div>
            </UiCard>

            <UiCard v-if="step === 'loading'" title="Проверяем файл" subtitle="Валидация периода, кодов и дублей">
              <div class="row"><span class="spinner"></span><span class="muted">Читаем строки и сверяем справочник…</span></div>
              <div class="stack stack--sm upload-progress">
                <div class="skeleton skeleton--line skeleton--w70"></div>
                <div class="skeleton skeleton--line skeleton--w92"></div>
                <div class="skeleton skeleton--line skeleton--w54"></div>
              </div>
            </UiCard>

            <UiCard v-if="step === 'error' && result" title="Импорт остановлен" subtitle="Файл не применён">
              <div class="callout callout--danger">
                <div class="callout__icon">!</div>
                <div>
                  <div class="callout__title">{{ result.errors.length ? importErrorHelp(result.errors[0]) : 'Файл не прошёл проверку' }}</div>
                  <div>Исправьте файл и загрузите его снова. Частичное применение для этой ошибки запрещено.</div>
                </div>
              </div>
              <div class="stack stack--sm section">
                <div v-for="(error,index) in visibleErrors" :key="index" class="row row--between">
                  <span>{{ error.sheet || '—' }} · {{ importErrorCell(error) }}</span>
                  <UiBadge tone="danger">{{ error.code }}</UiBadge>
                </div>
              </div>
              <TablePager v-model:page="errorPage" :pages="errorPages" :total="result.errors.length" :size="size"/>
              <template #footer>
                <UiButton variant="secondary" @click="reset">Выбрать другой файл</UiButton>
                <UiButton variant="primary" @click="downloadErrors()">Скачать проблемные строки</UiButton>
              </template>
            </UiCard>

            <UiCard v-if="step === 'preview' && result" title="Предпросмотр импорта" :subtitle="result.fileName + ' · загружен ' + formatDate(TODAY)">
              <div class="grid grid--3 section">
                <UiStat v-if="tab === 'clients'" label="Будет создано" :value="result.counters.created" tone="accent" />
                <UiStat v-if="tab === 'clients'" label="Будет обновлено" :value="result.counters.updated" />
                <UiStat v-if="tab === 'slice'" label="Будет принято" :value="result.counters.accepted" tone="accent" />
                <UiStat label="Ошибок" :value="result.counters.errors" :tone="result.counters.errors ? 'danger' : ''" />
                <UiStat label="Строк в файле" :value="result.counters.total" />
              </div>

              <div v-if="result.notes?.length" class="stack stack--sm section">
                <div v-for="note in result.notes" :key="note" class="callout callout--accent">
                  <div class="callout__icon">i</div>
                  <div>{{ note }}</div>
                </div>
              </div>

              <p v-if="newPeriods" class="small">После сохранения появятся периоды: {{ newPeriods }}</p>
              <div v-if="unmatched.length" class="callout callout--warning section">
                <div class="stack">
                  <strong>ID без пары в справочнике: {{ unmatched.length }}</strong>
                  <p>Передайте список поставщику для сверки. Дополните справочник подтверждёнными ID до сохранения среза.</p>
                  <div class="row"><UiButton size="sm" @click="downloadUnmatched">Скачать список для сверки</UiButton></div>
                </div>
              </div>

              <div v-if="result.missingClient" class="callout callout--warning section">
                <div class="callout__icon">!</div>
                <div><strong>{{ result.missingClient.name }}</strong> отсутствует в новом срезе. После подтверждения клиент не удалится, а получит пометку «нет в последнем срезе».</div>
              </div>

              <div class="table-wrap section">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Строка</th>
                      <th>ID клиента</th>
                      <th v-if="tab === 'slice'">Период</th>
                      <th v-if="tab === 'clients'">Клиент</th>
                      <th v-if="tab === 'slice'">Всего</th>
                      <th v-if="tab === 'slice'">Не передано</th>
                      <th>Статус</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(row,index) in visibleRows" :key="index">
                      <td class="mono">{{ row.row }}</td>
                      <td class="mono">{{ row.externalId }}</td>
                      <td v-if="tab === 'slice'">{{ row.period ?? '—' }}</td>
                      <td v-if="tab === 'clients'">{{ row.name || 'Клиент ' + row.externalId }}</td>
                      <td v-if="tab === 'slice'">
                        {{ row.total ?? row.inheritedTotal ?? '—' }}
                        <div v-if="row.inherited" class="table__secondary">Унаследовано</div>
                      </td>
                      <td v-if="tab === 'slice'">{{ row.unsent ?? '—' }}</td>
                      <td>
                        <UiBadge :tone="row.status === 'error' ? 'danger' : row.action === 'create' ? 'accent' : 'success'">
                          {{ row.status === 'error' ? 'Ошибка' : row.action === 'create' ? 'Создать' : 'Обновить' }}
                        </UiBadge>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <TablePager v-model:page="rowPage" :pages="rowPages" :total="result.rows?.length ?? 0" :size="size"/>
              <label v-if="result.errors.length" class="row section"><input v-model="acceptPartial" type="checkbox" /> Принимаю только корректные строки; ошибочные будут пропущены</label>
              <div v-if="result.errors.length" class="section">
                <div class="section__header">
                  <div class="section__title"><h2>Ошибки</h2><span class="section__count">{{ result.errors.length }}</span></div>
                  <UiButton size="sm" variant="secondary" @click="downloadErrors()">Скачать CSV</UiButton>
                </div>
                <div class="table-wrap">
                  <table class="table">
                    <thead><tr><th>Лист</th><th>Ячейка</th><th>ID клиента</th><th>Код</th><th>Что исправить в Excel</th></tr></thead>
                    <tbody>
                      <tr v-for="(error,index) in visibleErrors" :key="index">
                        <td>{{ error.sheet || '—' }}</td>
                        <td class="mono">{{ importErrorCell(error) }}</td>
                        <td>{{ error.external_id || '—' }}</td>
                        <td><UiBadge tone="danger">{{ error.code }}</UiBadge></td>
                        <td>{{ importErrorHelp(error) }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <TablePager v-model:page="errorPage" :pages="errorPages" :total="result.errors.length" :size="size"/>
              <template #footer>
                <UiButton variant="secondary" @click="reset">Отменить</UiButton>
                <UiButton variant="primary" :loading="loading" :disabled="!canConfirm" @click="confirm">Подтвердить импорт</UiButton>
              </template>
            </UiCard>

            <UiCard v-if="step === 'done'" title="Импорт завершён" :subtitle="live ? 'Данные сохранены' : 'Изменения применены к демо-базе'">
 <UiButton v-if="result?.errors?.length" variant="secondary" @click="downloadErrors()">Скачать проблемные строки</UiButton>
              <div class="callout callout--accent section">
                <div class="callout__icon">✓</div>
                <div>
                  <div class="callout__title">{{ tab === 'clients' ? 'Клиенты обновлены' : 'Срез принят' }}</div>
                  <div v-if="tab === 'clients'">Создано: {{ doneSummary.created }}, обновлено: {{ doneSummary.updated }}. Клиенты, которых нет в файле, не удалены.</div>
                  <div v-else>Принято строк: {{ doneSummary.accepted }}, ошибок: {{ doneSummary.errors }}. Данные доступны в карточках клиентов.</div>
                </div>
              </div>
              <div class="row row--wrap">
                <UiButton v-if="unmatched.length" @click="downloadUnmatched">Скачать список для сверки</UiButton>
                <UiButton variant="primary" @click="reset">Загрузить ещё</UiButton>
                <UiButton variant="secondary" @click="$emit('navigate', 'clients')">Перейти к клиентам</UiButton>
              </div>
            </UiCard>
          </div>

          <div class="stack stack--lg">
            <UiCard v-if="!live" title="Демо-сценарии" subtitle="Нажмите, чтобы воспроизвести сценарий из ТЗ">
              <div class="demo-list">
                <button v-for="demo in demos" :key="demo.kind" type="button" class="demo-item" @click="run(demo.kind)">
                  <span>
                    <span class="demo-item__title">{{ demo.title }}</span>
                    <span class="demo-item__text">{{ demo.text }}</span>
                  </span>
                  <span class="muted">→</span>
                </button>
              </div>
            </UiCard>

            <UiCard title="Правила импорта" soft>
              <div class="stack stack--sm small">
                <div class="row row--top"><span class="badge badge--danger">1</span><span>Дубли считаются ошибками. В срезе отклоняются все повторы одного клиента за один период.</span></div>
                <div class="row row--top"><span class="badge badge--warning">2</span><span>Неизвестный код — ошибка строки, валидные строки можно принять.</span></div>
                <div class="row row--top"><span class="badge badge--warning">3</span><span>Строки с #N/A отклоняются. Проверьте указанные ячейки в исходном Excel.</span></div>
                <div class="row row--top"><span class="badge badge--accent">4</span><span>Без поля «Всего» значение наследуется из прошлого среза.</span></div>
                <div class="row row--top"><span class="badge badge--success">5</span><span>Клиент, которого нет в срезе, не удаляется.</span></div>
              </div>
            </UiCard>

            <UiCard v-if="result" title="Текущий файл" soft>
              <div class="file-chip">▤ {{ result.fileName }}</div>
              <div class="small muted import-note">Дата загрузки: {{ formatDate(TODAY) }}</div>
              <div class="small muted import-note">Предпросмотр не меняет данные. Изменения применяются только по кнопке «Подтвердить импорт».</div>
            </UiCard>
          </div>
        </div>
        <details v-if="live" class="card section" @toggle="$event.target.open && loadHistory()">
          <summary>История импорта</summary>
          <p v-if="historyBusy" role="status">Загружаем историю…</p>
          <div v-if="historyError" role="alert">{{ historyError }}
            <UiButton size="sm" @click="loadHistory(historyPage)">Повторить</UiButton>
          </div>
          <template v-if="importHistory">
            <div class="table-wrap">
              <table class="table table--compact">
                <thead><tr><th>Дата загрузки</th><th>Файл</th><th>Период</th><th>Принято</th><th>Ошибки</th></tr></thead>
                <tbody>
                  <tr v-for="job in importHistory.data" :key="job.id">
                    <td>{{ formatDate(job.created_at.slice(0, 10)) }}</td>
                    <td><span class="table__primary">{{ job.file_name }}</span><div class="table__secondary">{{ job.kind === 'clients' ? 'Справочник' : 'Срез' }}</div></td>
                    <td>{{ job.period_scope.map(periodLabel).join(', ') || '—' }}</td>
                    <td>{{ job.rows_ok }}</td>
                    <td><UiButton v-if="job.rows_errors" size="sm" @click="downloadErrors(job.id)">CSV ({{ job.rows_errors }})</UiButton><span v-else>0</span></td>
                  </tr>
                  <tr v-if="!importHistory.data.length"><td colspan="5">Сохранённых импортов пока нет.</td></tr>
                </tbody>
              </table>
            </div>
            <TablePager :page="historyPage" :pages="Math.ceil(importHistory.meta.total / historySize)"
              :total="importHistory.meta.total" :size="historySize" @update:page="loadHistory" />
          </template>
        </details>
      </template>
    </div>
  `,
});
