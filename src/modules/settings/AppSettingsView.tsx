import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRightLeft,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Globe,
  Headphones,
  Mail,
  MapPin,
  Palette,
  Paperclip,
  Phone,
  PlugZap,
  RefreshCw,
  Save,
  Scale,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import licenseFrRaw from "../../../docs/LICENSE.fr.txt?raw";
import licenseEnRaw from "../../../LICENSE?raw";
import {
  extractErrorMessage,
  ipcClient,
  type LocalToPostgresMigrationReport,
  type MigrationConflictMode,
  type PgConnectionTestResult,
} from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { useSessionStore } from "@core/session/useSessionStore";
import {
  COLOR_TEMPLATES,
  DEFAULT_WORKING_DAYS,
  useAppSettingsStore,
  type OrganizationInfo,
} from "@core/settings/useAppSettingsStore";
import { AiSettingsPanel } from "@modules/ai/AiSettingsPanel";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  UpdatePanel,
} from "@shared/index";

type SettingsTab =
  | "working_days"
  | "colors"
  | "organization"
  | "ai"
  | "migration"
  | "updates"
  | "license";

function formatVolume(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

/** Ordre d'affichage des jours : Lundi (1) ... Samedi (6), Dimanche (0) */
const ORDERED_WEEKDAYS: { day: number; key: string }[] = [
  { day: 1, key: "mon" },
  { day: 2, key: "tue" },
  { day: 3, key: "wed" },
  { day: 4, key: "thu" },
  { day: 5, key: "fri" },
  { day: 6, key: "sat" },
  { day: 0, key: "sun" },
];

export function AppSettingsView() {
  const { t, i18n } = useTranslation();
  const status = useSessionStore((s) => s.status);
  const currentUser = status?.currentUser;
  const isGlobalAdmin = currentUser?.globalRole === "ADMIN";
  const isOnlineMode = status?.mode === "online_postgres";

  const workingDays = useAppSettingsStore((s) => s.workingDays);
  const toggleWorkingDay = useAppSettingsStore((s) => s.toggleWorkingDay);
  const setWorkingDays = useAppSettingsStore((s) => s.setWorkingDays);
  const colorTemplate = useAppSettingsStore((s) => s.colorTemplate);
  const setColorTemplate = useAppSettingsStore((s) => s.setColorTemplate);
  const organization = useAppSettingsStore((s) => s.organization);
  const setOrganization = useAppSettingsStore((s) => s.setOrganization);

  const route = useWorkspaceNavStore((s) => s.route);
  const initialSettingsTab: SettingsTab =
    route.kind === "app-settings" &&
    (route.tab === "working_days" ||
      route.tab === "colors" ||
      route.tab === "organization" ||
      route.tab === "ai" ||
      route.tab === "migration" ||
      route.tab === "updates" ||
      route.tab === "license")
      ? route.tab
      : "working_days";
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialSettingsTab);

  useEffect(() => {
    if (
      route.kind === "app-settings" &&
      route.tab &&
      (route.tab === "working_days" ||
        route.tab === "colors" ||
        route.tab === "organization" ||
        route.tab === "ai" ||
        route.tab === "migration" ||
        route.tab === "updates" ||
        route.tab === "license")
    ) {
      setActiveTab(route.tab);
    }
  }, [route]);
  const [orgForm, setOrgForm] = useState<OrganizationInfo>(organization);
  const [orgSaved, setOrgSaved] = useState(false);
  const [licenseLang, setLicenseLang] = useState<"fr" | "en">(() =>
    i18n.language?.startsWith("en") ? "en" : "fr",
  );
  const [licenseCopied, setLicenseCopied] = useState(false);

  // État de l'onglet Migration Local -> PostgreSQL
  const [selectedProfileId, setSelectedProfileId] = useState<string>("");
  const [conflictMode, setConflictMode] = useState<MigrationConflictMode>("skip_existing");
  const [pgTestResult, setPgTestResult] = useState<PgConnectionTestResult | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);
  const [migrationReport, setMigrationReport] = useState<LocalToPostgresMigrationReport | null>(
    null,
  );

  const profilesQuery = useQuery({
    queryKey: ["launcher", "onlineProfiles"],
    queryFn: () => ipcClient.listOnlineProfiles(),
  });

  const pgProfiles = profilesQuery.data ?? [];
  const effectiveProfileId = selectedProfileId || pgProfiles[0]?.id || "";

  const testPgMut = useMutation({
    mutationFn: (profileId: string) => ipcClient.testOnlineConnection({ profileId }),
    onSuccess: (res) => {
      setMigrationError(null);
      setPgTestResult(res);
    },
    onError: (err) => {
      setPgTestResult(null);
      setMigrationError(extractErrorMessage(err));
    },
  });

  const migrateMut = useMutation({
    mutationFn: () =>
      ipcClient.migrateLocalToPostgres(
        isOnlineMode ? null : effectiveProfileId || null,
        conflictMode,
      ),
    onSuccess: (report) => {
      setMigrationError(null);
      setMigrationReport(report);
    },
    onError: (err) => {
      setMigrationReport(null);
      setMigrationError(extractErrorMessage(err));
    },
  });

  const displayedLicenseText = licenseLang === "fr" ? licenseFrRaw : licenseEnRaw;

  useEffect(() => {
    setLicenseLang(i18n.language?.startsWith("en") ? "en" : "fr");
  }, [i18n.language]);

  useEffect(() => {
    setOrgForm(organization);
  }, [organization]);

  const handleSaveOrg = (e: FormEvent) => {
    e.preventDefault();
    if (!isGlobalAdmin) return;
    setOrganization(orgForm);
    setOrgSaved(true);
    window.setTimeout(() => setOrgSaved(false), 2500);
  };

  const handleCopyLicense = async () => {
    try {
      await navigator.clipboard.writeText(displayedLicenseText);
      setLicenseCopied(true);
      window.setTimeout(() => setLicenseCopied(false), 2000);
    } catch {
      // Clipboard API non disponible dans certains contextes de test
    }
  };

  const tabs: { id: SettingsTab; icon: typeof CalendarDays; labelKey: string }[] = [
    { id: "working_days", icon: CalendarDays, labelKey: "appSettings.tabs.workingDays" },
    { id: "colors", icon: Palette, labelKey: "appSettings.tabs.colors" },
    { id: "organization", icon: Building2, labelKey: "appSettings.tabs.organization" },
    { id: "ai", icon: Sparkles, labelKey: "appSettings.tabs.ai" },
    { id: "migration", icon: ArrowRightLeft, labelKey: "appSettings.tabs.migration" },
    { id: "updates", icon: RefreshCw, labelKey: "appSettings.tabs.updates" },
    { id: "license", icon: Scale, labelKey: "appSettings.tabs.license" },
  ];

  const hasOrgSummary = Boolean(
    orgForm.companyName.trim() ||
      orgForm.address.trim() ||
      orgForm.phone.trim() ||
      orgForm.managerName.trim() ||
      orgForm.siret.trim() ||
      orgForm.itSupportEmail.trim() ||
      orgForm.itSupportPhone.trim(),
  );

  const hasActivePgConnection =
    isOnlineMode || (pgProfiles.length > 0 && Boolean(pgTestResult?.ok));

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight">
          <Settings className="h-5 w-5 text-brand-500" />
          {t("appSettings.title")}
        </h1>
        <p className="mt-0.5 text-xs text-text-secondary">{t("appSettings.subtitle")}</p>
      </div>

      {/* Onglets de navigation */}
      <div className="flex flex-wrap items-center gap-1 border-b border-border-default">
        {tabs.map(({ id, icon: Icon, labelKey }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
              activeTab === id
                ? "border-brand-600 text-brand-600 dark:text-brand-500"
                : "border-transparent text-text-secondary hover:text-text-primary"
            }`}
          >
            <Icon className="h-4 w-4" />
            {t(labelKey)}
          </button>
        ))}
      </div>

      {/* Onglet 1 : Jours travaillés */}
      {activeTab === "working_days" ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm">{t("appSettings.workingDays.title")}</CardTitle>
                <CardDescription>{t("appSettings.workingDays.subtitle")}</CardDescription>
              </div>
              <Badge variant="brand">
                {t("appSettings.workingDays.countBadge", { count: workingDays.length })}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7">
              {ORDERED_WEEKDAYS.map(({ day, key }) => {
                const checked = workingDays.includes(day);
                return (
                  <label
                    key={day}
                    className={`flex items-center gap-2.5 rounded-xl border p-3.5 text-xs font-medium transition-colors cursor-pointer select-none ${
                      checked
                        ? "border-brand-500/60 bg-brand-50/70 text-text-primary dark:bg-brand-50/35"
                        : "border-border-default bg-bg-secondary/50 text-text-muted hover:border-border-strong"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleWorkingDay(day)}
                      className="h-4 w-4 shrink-0 rounded accent-brand-600 cursor-pointer"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {t(`appSettings.workingDays.days.${key}`)}
                      </p>
                      <p className="text-[10px] text-text-muted">
                        {checked
                          ? t("appSettings.workingDays.worked")
                          : t("appSettings.workingDays.nonWorked")}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-text-muted">{t("appSettings.workingDays.presets")} :</span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setWorkingDays([...DEFAULT_WORKING_DAYS])}
              >
                {t("appSettings.workingDays.presetMonFri")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setWorkingDays([1, 2, 3, 4, 5, 6])}
              >
                {t("appSettings.workingDays.presetMonSat")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setWorkingDays([0, 1, 2, 3, 4, 5, 6])}
              >
                {t("appSettings.workingDays.presetAll")}
              </Button>
            </div>

            <div className="rounded-xl border border-border-default bg-bg-secondary/50 px-4 py-3 text-xs leading-relaxed text-text-secondary">
              {t("appSettings.workingDays.calendarNote")}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Onglet 2 : Template de couleurs (6 choix harmonieux) */}
      {activeTab === "colors" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t("appSettings.colors.title")}</CardTitle>
            <CardDescription>{t("appSettings.colors.subtitle")}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {COLOR_TEMPLATES.map((tpl) => {
              const isSelected = colorTemplate === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setColorTemplate(tpl.id)}
                  aria-pressed={isSelected}
                  className={`flex flex-col gap-3 rounded-xl border p-4 text-left transition-all cursor-pointer ${
                    isSelected
                      ? "border-brand-600 bg-brand-50/40 ring-2 ring-brand-500/30 dark:bg-brand-50/20"
                      : "border-border-default bg-bg-primary hover:border-brand-500/40"
                  }`}
                >
                  {/* Aperçu miniature harmonieux du template */}
                  <div
                    className="flex h-20 w-full overflow-hidden rounded-lg border"
                    style={{
                      backgroundColor: tpl.swatches.bg,
                      borderColor: tpl.swatches.border,
                    }}
                  >
                    <div
                      className="flex w-1/4 flex-col gap-1.5 border-r p-2"
                      style={{
                        backgroundColor: tpl.swatches.surface,
                        borderColor: tpl.swatches.border,
                      }}
                    >
                      <span
                        className="h-2.5 w-8 rounded-sm"
                        style={{ backgroundColor: tpl.swatches.accent }}
                      />
                      <span
                        className="h-1.5 w-full rounded-sm"
                        style={{ backgroundColor: tpl.swatches.accentSoft }}
                      />
                      <span
                        className="h-1.5 w-3/4 rounded-sm"
                        style={{ backgroundColor: tpl.swatches.border }}
                      />
                    </div>
                    <div className="flex flex-1 flex-col justify-between p-2">
                      <div className="flex items-center justify-between">
                        <span
                          className="h-2 w-16 rounded-sm"
                          style={{ backgroundColor: tpl.swatches.border }}
                        />
                        <span
                          className="h-4 w-10 rounded-md"
                          style={{ backgroundColor: tpl.swatches.accent }}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <span
                          className="h-7 rounded border"
                          style={{
                            backgroundColor: tpl.swatches.surface,
                            borderColor: tpl.swatches.border,
                          }}
                        />
                        <span
                          className="h-7 rounded border"
                          style={{
                            backgroundColor: tpl.swatches.accentSoft,
                            borderColor: tpl.swatches.border,
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-text-primary">{t(tpl.labelKey)}</p>
                      <p className="mt-0.5 text-xs text-text-muted">{t(tpl.descriptionKey)}</p>
                    </div>
                    {isSelected ? (
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    ) : (
                      <span
                        className="mt-0.5 h-5 w-5 shrink-0 rounded-full border border-border-default"
                        style={{ backgroundColor: tpl.swatches.accent }}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      {/* Onglet 3 : Informations sur votre organisation */}
      {activeTab === "organization" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm">{t("appSettings.organization.title")}</CardTitle>
                  <CardDescription>{t("appSettings.organization.subtitle")}</CardDescription>
                </div>
                {!isGlobalAdmin ? (
                  <Badge variant="neutral">{t("appSettings.organization.readOnlyBadge")}</Badge>
                ) : null}
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveOrg} className="flex flex-col gap-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    id="org-company-name"
                    label={t("appSettings.organization.companyName")}
                    placeholder={t("appSettings.organization.companyNamePlaceholder")}
                    value={orgForm.companyName}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, companyName: e.target.value }))}
                  />
                  <Input
                    id="org-legal-form"
                    label={t("appSettings.organization.legalForm")}
                    placeholder={t("appSettings.organization.legalFormPlaceholder")}
                    value={orgForm.legalForm}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, legalForm: e.target.value }))}
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    id="org-siret"
                    label={t("appSettings.organization.siret")}
                    placeholder="123 456 789 00012"
                    value={orgForm.siret}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, siret: e.target.value }))}
                  />
                  <Input
                    id="org-vat"
                    label={t("appSettings.organization.vatNumber")}
                    placeholder="FR12 345678901"
                    value={orgForm.vatNumber}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, vatNumber: e.target.value }))}
                  />
                </div>

                <Input
                  id="org-address"
                  label={t("appSettings.organization.address")}
                  placeholder={t("appSettings.organization.addressPlaceholder")}
                  value={orgForm.address}
                  disabled={!isGlobalAdmin}
                  onChange={(e) => setOrgForm((f) => ({ ...f, address: e.target.value }))}
                />

                <div className="grid gap-3 sm:grid-cols-3">
                  <Input
                    id="org-postal-code"
                    label={t("appSettings.organization.postalCode")}
                    placeholder="75001"
                    value={orgForm.postalCode}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, postalCode: e.target.value }))}
                  />
                  <Input
                    id="org-city"
                    label={t("appSettings.organization.city")}
                    placeholder="Paris"
                    value={orgForm.city}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, city: e.target.value }))}
                  />
                  <Input
                    id="org-country"
                    label={t("appSettings.organization.country")}
                    placeholder="France"
                    value={orgForm.country}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, country: e.target.value }))}
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <Input
                    id="org-phone"
                    label={t("appSettings.organization.phone")}
                    placeholder="+33 1 23 45 67 89"
                    value={orgForm.phone}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, phone: e.target.value }))}
                  />
                  <Input
                    id="org-email"
                    type="email"
                    label={t("appSettings.organization.email")}
                    placeholder="contact@entreprise.fr"
                    value={orgForm.email}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, email: e.target.value }))}
                  />
                  <Input
                    id="org-website"
                    label={t("appSettings.organization.website")}
                    placeholder="https://www.entreprise.fr"
                    value={orgForm.website}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, website: e.target.value }))}
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <Input
                    id="org-manager-name"
                    label={t("appSettings.organization.managerName")}
                    placeholder={t("appSettings.organization.managerNamePlaceholder")}
                    value={orgForm.managerName}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, managerName: e.target.value }))}
                  />
                  <Input
                    id="org-manager-title"
                    label={t("appSettings.organization.managerTitle")}
                    placeholder={t("appSettings.organization.managerTitlePlaceholder")}
                    value={orgForm.managerTitle}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, managerTitle: e.target.value }))}
                  />
                  <Input
                    id="org-dpo"
                    label={t("appSettings.organization.dpoContact")}
                    placeholder="dpo@entreprise.fr"
                    value={orgForm.dpoContact}
                    disabled={!isGlobalAdmin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, dpoContact: e.target.value }))}
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-border-default bg-bg-secondary/40 p-3">
                  <Input
                    id="org-it-email"
                    type="email"
                    label={t("appSettings.organization.itSupportEmail")}
                    placeholder="support-it@entreprise.fr"
                    value={orgForm.itSupportEmail}
                    disabled={!isGlobalAdmin}
                    onChange={(e) =>
                      setOrgForm((f) => ({ ...f, itSupportEmail: e.target.value }))
                    }
                  />
                  <Input
                    id="org-it-phone"
                    label={t("appSettings.organization.itSupportPhone")}
                    placeholder="+33 1 23 45 67 00"
                    value={orgForm.itSupportPhone}
                    disabled={!isGlobalAdmin}
                    onChange={(e) =>
                      setOrgForm((f) => ({ ...f, itSupportPhone: e.target.value }))
                    }
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="org-legal-notice"
                    className="text-xs font-medium text-text-secondary"
                  >
                    {t("appSettings.organization.legalNotice")}
                  </label>
                  <textarea
                    id="org-legal-notice"
                    rows={3}
                    disabled={!isGlobalAdmin}
                    value={orgForm.legalNotice}
                    onChange={(e) => setOrgForm((f) => ({ ...f, legalNotice: e.target.value }))}
                    placeholder={t("appSettings.organization.legalNoticePlaceholder")}
                    className="w-full rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-xs text-text-primary focus:border-brand-500 focus:outline-none disabled:opacity-60"
                  />
                </div>

                {isGlobalAdmin ? (
                  <div className="flex items-center justify-end gap-3 pt-1">
                    {orgSaved ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-status-success">
                        <Check className="h-3.5 w-3.5" />
                        {t("appSettings.organization.saved")}
                      </span>
                    ) : null}
                    <Button type="submit" leftIcon={<Save className="h-4 w-4" />}>
                      {t("common.save")}
                    </Button>
                  </div>
                ) : null}
              </form>
            </CardContent>
          </Card>

          {/* Fiche de synthèse légale */}
          <Card className="self-start">
            <CardHeader>
              <CardTitle className="text-sm">{t("appSettings.organization.summaryTitle")}</CardTitle>
              <CardDescription>{t("appSettings.organization.summarySubtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-xs">
              {!hasOrgSummary ? (
                <p className="rounded-lg border border-dashed border-border-default p-4 text-center text-text-muted">
                  {t("appSettings.organization.emptySummary")}
                </p>
              ) : (
                <>
                  <div>
                    <p className="text-sm font-bold text-text-primary">
                      {orgForm.companyName || "—"}
                    </p>
                    {orgForm.legalForm ? (
                      <p className="text-[11px] text-text-muted">{orgForm.legalForm}</p>
                    ) : null}
                  </div>
                  {orgForm.siret || orgForm.vatNumber ? (
                    <div className="rounded-lg bg-bg-secondary/60 p-2.5 font-mono text-[11px] text-text-secondary">
                      {orgForm.siret ? (
                        <p>
                          {t("appSettings.organization.siret")} : {orgForm.siret}
                        </p>
                      ) : null}
                      {orgForm.vatNumber ? (
                        <p>
                          {t("appSettings.organization.vatNumber")} : {orgForm.vatNumber}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {orgForm.address || orgForm.city ? (
                    <p className="flex items-start gap-2 text-text-secondary">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-muted" />
                      <span>
                        {[orgForm.address, `${orgForm.postalCode} ${orgForm.city}`.trim(), orgForm.country]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    </p>
                  ) : null}
                  {orgForm.phone ? (
                    <p className="flex items-center gap-2 text-text-secondary">
                      <Phone className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                      <span>{orgForm.phone}</span>
                    </p>
                  ) : null}
                  {orgForm.email ? (
                    <p className="flex items-center gap-2 text-text-secondary">
                      <Mail className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                      <span>{orgForm.email}</span>
                    </p>
                  ) : null}
                  {orgForm.website ? (
                    <p className="flex items-center gap-2 text-text-secondary">
                      <Globe className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                      <span className="truncate">{orgForm.website}</span>
                    </p>
                  ) : null}
                  {orgForm.managerName ? (
                    <p className="flex items-start gap-2 text-text-secondary">
                      <UserCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-muted" />
                      <span>
                        <strong>{orgForm.managerName}</strong>
                        {orgForm.managerTitle ? ` — ${orgForm.managerTitle}` : ""}
                      </span>
                    </p>
                  ) : null}
                  {orgForm.dpoContact ? (
                    <p className="text-[11px] text-text-muted">
                      {t("appSettings.organization.dpoContact")} : {orgForm.dpoContact}
                    </p>
                  ) : null}
                  {orgForm.itSupportEmail || orgForm.itSupportPhone ? (
                    <div className="rounded-lg border border-brand-500/25 bg-brand-50/40 p-2.5 text-[11px] dark:bg-brand-50/20">
                      <p className="mb-1 flex items-center gap-1.5 font-semibold text-text-primary">
                        <Headphones className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                        {t("appSettings.organization.itSupportTitle")}
                      </p>
                      {orgForm.itSupportEmail ? (
                        <p className="text-text-secondary">{orgForm.itSupportEmail}</p>
                      ) : null}
                      {orgForm.itSupportPhone ? (
                        <p className="text-text-secondary">{orgForm.itSupportPhone}</p>
                      ) : null}
                    </div>
                  ) : null}
                  {orgForm.legalNotice ? (
                    <p className="border-t border-border-default pt-2 whitespace-pre-wrap text-[11px] leading-relaxed text-text-muted">
                      {orgForm.legalNotice}
                    </p>
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Onglet 4 : Migration Local -> PostgreSQL */}
      {activeTab === "migration" ? (
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Database className="h-4 w-4 text-brand-500" />
                    {t("appSettings.migration.title")}
                  </CardTitle>
                  <CardDescription>{t("appSettings.migration.subtitle")}</CardDescription>
                </div>
                <Badge variant={hasActivePgConnection ? "success" : "warning"}>
                  {hasActivePgConnection
                    ? t("appSettings.migration.statusConnected")
                    : t("appSettings.migration.statusNoConnection")}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {migrationError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{migrationError}</span>
                </div>
              ) : null}

              {/* Cas 1 : Mode Online actif OU profils PostgreSQL configurés */}
              {isOnlineMode || pgProfiles.length > 0 ? (
                <div className="flex flex-col gap-4">
                  <div className="rounded-xl border border-border-default bg-bg-primary p-4 text-xs">
                    <p className="font-semibold text-text-primary">
                      {isOnlineMode
                        ? t("appSettings.migration.onlineActiveLabel")
                        : t("appSettings.migration.selectProfileLabel")}
                    </p>
                    {isOnlineMode ? (
                      <p className="mt-1 font-mono text-[11px] text-text-secondary">
                        {status?.storageLabel ?? "PostgreSQL"}
                      </p>
                    ) : (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <select
                          aria-label={t("appSettings.migration.selectProfileLabel")}
                          value={effectiveProfileId}
                          onChange={(e) => {
                            setSelectedProfileId(e.target.value);
                            setPgTestResult(null);
                            setMigrationError(null);
                          }}
                          className="h-9 min-w-64 flex-1 rounded-lg border border-border-default bg-bg-elevated px-3 text-xs text-text-primary"
                        >
                          {pgProfiles.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} — {p.host}:{p.port}/{p.database}
                            </option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!effectiveProfileId || testPgMut.isPending}
                          onClick={() => testPgMut.mutate(effectiveProfileId)}
                          leftIcon={<PlugZap className="h-3.5 w-3.5" />}
                        >
                          {testPgMut.isPending
                            ? t("launcher.online.testing")
                            : t("launcher.online.testButton")}
                        </Button>
                      </div>
                    )}

                    {pgTestResult?.ok ? (
                      <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-status-success">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t("launcher.online.testSuccess", {
                          latency: pgTestResult.latencyMs,
                          tls: pgTestResult.tlsUsed
                            ? t("launcher.online.tlsActive")
                            : t("launcher.online.tlsOff"),
                          version: pgTestResult.serverVersion,
                        })}
                      </p>
                    ) : null}
                  </div>

                  {hasActivePgConnection ? (
                    <div className="flex flex-col gap-4 rounded-xl border border-emerald-500/35 bg-emerald-500/8 p-4 text-xs">
                      <p className="leading-relaxed text-text-secondary">
                        {t("appSettings.migration.readyHint")}
                      </p>

                      {/* Sélecteur de résolution des conflits (projets existants) */}
                      <div className="flex flex-col gap-2 rounded-lg border border-border-default bg-bg-elevated p-3">
                        <p className="text-xs font-semibold text-text-primary">
                          {t("appSettings.migration.conflictModeTitle")}
                        </p>
                        <div className="grid gap-2 md:grid-cols-3">
                          {(
                            [
                              {
                                value: "skip_existing" as const,
                                titleKey: "appSettings.migration.conflictSkipTitle",
                                descKey: "appSettings.migration.conflictSkipDesc",
                              },
                              {
                                value: "overwrite" as const,
                                titleKey: "appSettings.migration.conflictOverwriteTitle",
                                descKey: "appSettings.migration.conflictOverwriteDesc",
                              },
                              {
                                value: "copy" as const,
                                titleKey: "appSettings.migration.conflictCopyTitle",
                                descKey: "appSettings.migration.conflictCopyDesc",
                              },
                            ] as const
                          ).map((opt) => {
                            const selected = conflictMode === opt.value;
                            return (
                              <label
                                key={opt.value}
                                className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 transition-colors ${
                                  selected
                                    ? "border-brand-500 bg-brand-50/60 dark:bg-brand-500/15"
                                    : "border-border-default bg-bg-primary hover:border-brand-500/40"
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="migration-conflict-mode"
                                  value={opt.value}
                                  checked={selected}
                                  onChange={() => setConflictMode(opt.value)}
                                  className="mt-0.5 accent-brand-600"
                                />
                                <div className="min-w-0">
                                  <p className="font-semibold text-text-primary">
                                    {t(opt.titleKey)}
                                  </p>
                                  <p className="mt-0.5 text-[11px] leading-snug text-text-muted">
                                    {t(opt.descKey)}
                                  </p>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="flex items-center gap-1.5 text-[11px] text-text-muted">
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-status-success" />
                          {isGlobalAdmin
                            ? t("appSettings.migration.safeGuarantee")
                            : t("appSettings.migration.adminOnly")}
                        </span>
                        <Button
                          disabled={!isGlobalAdmin || migrateMut.isPending}
                          onClick={() => migrateMut.mutate()}
                          leftIcon={<ArrowRightLeft className="h-4 w-4" />}
                        >
                          {migrateMut.isPending
                            ? t("appSettings.migration.migrating")
                            : t("appSettings.migration.startButton")}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Cas 2 : Aucune connexion PostgreSQL active -> orienter vers le Service Informatique */}
              {!hasActivePgConnection ? (
                <div className="flex flex-col gap-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-5">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="flex flex-col gap-1">
                      <p className="text-sm font-bold text-text-primary">
                        {t("appSettings.migration.noConnectionTitle")}
                      </p>
                      <p className="text-xs leading-relaxed text-text-secondary">
                        {t("appSettings.migration.noConnectionBody")}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border-default bg-bg-elevated p-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p className="flex items-center gap-2 text-xs font-bold text-text-primary">
                        <Headphones className="h-4 w-4 text-brand-500" />
                        {t("appSettings.organization.itSupportTitle")}
                      </p>
                      {isGlobalAdmin ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setActiveTab("organization")}
                        >
                          {t("appSettings.migration.editItContacts")}
                        </Button>
                      ) : null}
                    </div>
                    {organization.itSupportEmail || organization.itSupportPhone ? (
                      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
                        {organization.itSupportEmail ? (
                          <a
                            href={`mailto:${organization.itSupportEmail}`}
                            className="inline-flex items-center gap-1.5 font-medium text-brand-600 hover:underline dark:text-brand-400"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            {organization.itSupportEmail}
                          </a>
                        ) : null}
                        {organization.itSupportPhone ? (
                          <a
                            href={`tel:${organization.itSupportPhone}`}
                            className="inline-flex items-center gap-1.5 font-medium text-text-primary hover:underline"
                          >
                            <Phone className="h-3.5 w-3.5 text-brand-500" />
                            {organization.itSupportPhone}
                          </a>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-xs text-text-muted">
                        {t("appSettings.migration.itContactsMissing")}
                      </p>
                    )}
                  </div>
                </div>
              ) : null}

              {/* Rapport de migration enrichi (données + pièces jointes SHA-256 & OCTET_LENGTH) */}
              {migrationReport ? (
                <div className="flex flex-col gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs">
                  <p className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    {t("appSettings.migration.successTitle")} ({migrationReport.targetLabel})
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="rounded-lg bg-bg-elevated p-2.5 text-center">
                      <p className="text-[10px] text-text-muted">
                        {t("workspace.quickStats.spaces")}
                      </p>
                      <p className="font-mono text-base font-bold">
                        {migrationReport.spacesMigrated}
                      </p>
                    </div>
                    <div className="rounded-lg bg-bg-elevated p-2.5 text-center">
                      <p className="text-[10px] text-text-muted">
                        {t("workspace.quickStats.projects")}
                      </p>
                      <p className="font-mono text-base font-bold">
                        {migrationReport.projectsMigrated}
                      </p>
                    </div>
                    <div className="rounded-lg bg-bg-elevated p-2.5 text-center">
                      <p className="text-[10px] text-text-muted">{t("gantt.taskLabel")}</p>
                      <p className="font-mono text-base font-bold">
                        {migrationReport.tasksMigrated}
                      </p>
                    </div>
                    <div className="rounded-lg bg-bg-elevated p-2.5 text-center">
                      <p className="text-[10px] text-text-muted">
                        {t("appSettings.migration.skippedProjects")}
                      </p>
                      <p className="font-mono text-base font-bold">
                        {migrationReport.skippedExistingProjects}
                      </p>
                    </div>
                    <div className="rounded-lg bg-bg-elevated p-2.5 text-center">
                      <p className="flex items-center justify-center gap-1 text-[10px] text-text-muted">
                        <Paperclip className="h-3 w-3" />
                        {t("appSettings.migration.attachmentsVerified")}
                      </p>
                      <p className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
                        {migrationReport.attachmentsVerified} / {migrationReport.attachmentsMigrated}
                      </p>
                    </div>
                    <div className="rounded-lg bg-bg-elevated p-2.5 text-center">
                      <p className="text-[10px] text-text-muted">
                        {t("appSettings.migration.attachmentsVolume")}
                      </p>
                      <p className="font-mono text-base font-bold">
                        {formatVolume(migrationReport.attachmentsTotalBytes)}
                      </p>
                    </div>
                  </div>

                  {migrationReport.overwrittenProjects > 0 || migrationReport.copiedProjects > 0 ? (
                    <p className="text-[11px] text-text-secondary">
                      {migrationReport.overwrittenProjects > 0
                        ? t("appSettings.migration.overwrittenSummary", {
                            count: migrationReport.overwrittenProjects,
                          })
                        : null}
                      {migrationReport.overwrittenProjects > 0 && migrationReport.copiedProjects > 0
                        ? " · "
                        : null}
                      {migrationReport.copiedProjects > 0
                        ? t("appSettings.migration.copiedSummary", {
                            count: migrationReport.copiedProjects,
                          })
                        : null}
                    </p>
                  ) : null}

                  {migrationReport.integrityWarnings.length > 0 ? (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-800 dark:text-amber-200">
                      <p className="flex items-center gap-1.5 font-semibold">
                        <AlertCircle className="h-3.5 w-3.5" />
                        {t("appSettings.migration.integrityWarningsTitle", {
                          count: migrationReport.integrityWarnings.length,
                        })}
                      </p>
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px]">
                        {migrationReport.integrityWarnings.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Onglet Assistant IA (BYOK — Windows Credential Manager) */}
      {activeTab === "ai" ? <AiSettingsPanel /> : null}

      {/* Onglet Mises à jour automatiques (tauri-plugin-updater + GitHub Releases) */}
      {activeTab === "updates" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t("updater.title")}</CardTitle>
            <CardDescription>{t("updater.settingsDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            <UpdatePanel currentVersion="v2.1.4" />
          </CardContent>
        </Card>
      ) : null}

      {/* Onglet 5 : Licence intégrale GitHub (GNU AGPL v3.0 — FR & EN officiel) */}
      {activeTab === "license" ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-sm">{t("appSettings.license.title")}</CardTitle>
                  <Badge variant="brand">GNU AGPL v3.0</Badge>
                </div>
                <CardDescription>{t("appSettings.license.subtitle")}</CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 rounded-lg border border-border-default bg-bg-secondary p-0.5">
                  <button
                    type="button"
                    onClick={() => setLicenseLang("fr")}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      licenseLang === "fr"
                        ? "bg-bg-elevated text-text-primary shadow-xs"
                        : "text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    {t("appSettings.license.langFr")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLicenseLang("en")}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      licenseLang === "en"
                        ? "bg-bg-elevated text-text-primary shadow-xs"
                        : "text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    {t("appSettings.license.langEn")}
                  </button>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleCopyLicense()}
                  leftIcon={
                    licenseCopied ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )
                  }
                >
                  {licenseCopied ? t("appSettings.license.copied") : t("appSettings.license.copy")}
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {licenseLang === "fr" ? (
              <div className="rounded-lg border border-brand-500/25 bg-brand-50/60 px-3.5 py-2 text-xs text-text-secondary dark:bg-brand-50/25">
                {t("appSettings.license.frDisclaimer")}
              </div>
            ) : null}
            <pre className="max-h-[62vh] overflow-auto rounded-xl border border-border-default bg-bg-primary p-4 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-text-secondary">
              {displayedLicenseText}
            </pre>
          </CardContent>
        </Card>
      ) : null}
    </main>
  );
}
