import { useId, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { AlertCircle, ArrowRight, FileSearch } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type {
  Document,
  MonthlyActivityPoint,
} from "@openkeep/types";
import { DocumentProcessingIndicator } from "@/components/document-processing-indicator";
import { CategoryDot } from "@/components/layout/page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { colorForValue, formatCurrency } from "@/lib/explorer";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function formatSignal(signal: string): string {
  return signal
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

const STATUS_LABELS: Record<string, TranslationKey> = {
  ready: "documents.statusReady",
  pending: "documents.statusPending",
  processing: "documents.statusProcessing",
  failed: "documents.statusFailed",
};

/** A document status for people; an unknown status falls through as written. */
export function statusLabel(status: string, t: (key: TranslationKey) => string): string {
  const key = STATUS_LABELS[status];
  return key ? t(key) : status;
}

/** A small segmented switch: exactly one option is always active. */
export function SegmentedControl<TValue extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: TValue;
  onChange: (value: TValue) => void;
  options: Array<{ value: TValue; label: string; icon?: LucideIcon }>;
  className?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      spacing={1}
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        // Radix reports "" when the active item is pressed again; a view switch
        // always has a view, so that press is a no-op.
        if (next) onChange(next as TValue);
      }}
      className={cn("h-9 rounded-lg bg-muted p-[3px]", className)}
    >
      {options.map((option) => {
        const Icon = option.icon;
        return (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            className="h-full gap-1.5 rounded-md px-2.5 text-muted-foreground hover:bg-transparent data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-xs dark:data-[state=on]:bg-accent"
          >
            {Icon ? <Icon /> : null}
            {option.label}
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}

export function MetricRibbon({
  items,
}: {
  items: Array<{
    label: string;
    value: string;
    tone?: "rust" | "cobalt" | "neutral";
    icon?: ReactNode;
  }>;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((item) => (
        <Card
          key={item.label}
          className={cn(
            "gap-2 px-4 py-3.5 shadow-card",
            item.tone === "rust" && "bg-warning-soft ring-warning/20",
            item.tone === "cobalt" && "bg-brand-soft ring-brand/15",
          )}
        >
          <p className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
            <span className="min-w-0 truncate">{item.label}</span>
            {item.icon ? (
              <span className="shrink-0 [&_svg]:size-4">{item.icon}</span>
            ) : null}
          </p>
          <p
            title={item.value}
            className={cn(
              "num truncate text-xl font-semibold tracking-tight",
              item.tone === "rust" && "text-warning",
              item.tone === "cobalt" && "text-brand",
            )}
          >
            {item.value}
          </p>
        </Card>
      ))}
    </div>
  );
}

export function MiniSparkline({
  data,
  className,
}: {
  data: MonthlyActivityPoint[];
  className?: string;
}) {
  const { t } = useI18n();
  const fillId = useId();

  if (data.length === 0) {
    return (
      <div
        className={cn(
          "flex h-28 items-center justify-center rounded-lg bg-muted text-sm text-muted-foreground",
          className,
        )}
      >
        {t("shared.noActivity")}
      </div>
    );
  }

  const width = 320;
  const height = 110;
  const values = data.map((item) => item.count);
  const max = Math.max(...values, 1);
  const points = data.map((item, index) => {
    const x = data.length === 1 ? width / 2 : (index / (data.length - 1)) * width;
    const y = height - (item.count / max) * (height - 16) - 8;
    return `${x},${y}`;
  });
  const areaPoints = [`0,${height}`, ...points, `${width},${height}`].join(" ");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={cn("h-28 w-full overflow-visible", className)}
      role="img"
      aria-label={t("shared.sparklineLabel")}
    >
      <defs>
        <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={areaPoints} fill={`url(#${fillId})`} />
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {points.map((point, index) => {
        const [x, y] = point.split(",").map(Number);
        return (
          <circle
            key={`${data[index]?.month}-${point}`}
            cx={x}
            cy={y}
            r="3"
            fill="var(--card)"
            stroke="var(--chart-1)"
            strokeWidth="2"
          />
        );
      })}
    </svg>
  );
}

function QuietEmpty({ label }: { label: string }) {
  return (
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileSearch />
        </EmptyMedia>
        <EmptyDescription>{label}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function DocumentRows({
  documents,
}: {
  documents: Document[];
}) {
  const { t } = useI18n();

  if (documents.length === 0) {
    return <QuietEmpty label={t("shared.noDocuments")} />;
  }

  return (
    <div className="divide-y">
      {documents.map((document) => {
        const warnings = (document.metadata.intelligence?.validation?.warnings ?? []).slice(0, 2);
        const routedType = document.metadata.intelligence?.routing?.documentType;
        const ambiguous = document.reviewReasons.includes("classification_ambiguous");
        const unresolved = document.reviewReasons.includes("correspondent_unresolved");
        const hasSignals = ambiguous || unresolved || Boolean(routedType) || warnings.length > 0;
        const summary = document.metadata.intelligence?.summary?.value;
        const amount =
          document.amount !== null
            ? formatCurrency(document.amount, document.currency ?? "EUR")
            : null;

        const rowClassName =
          "group flex items-start gap-3 px-4 py-3.5 transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted/60 md:px-5";

        const content = (
          <>
            <CategoryDot
              className="mt-[7px]"
              color={colorForValue(document.correspondent?.name ?? document.status)}
            />

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="min-w-0 truncate text-sm font-medium">{document.title}</p>
                <DocumentProcessingIndicator document={document} />
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {document.documentType?.name ?? t("shared.document")} ·{" "}
                {document.correspondent?.name ?? t("dashboard.unfiled")} ·{" "}
                <span className="num whitespace-nowrap">
                  {format(new Date(document.issueDate ?? document.createdAt), "MMM d, yyyy")}
                </span>
              </p>
              {summary ? (
                <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground">{summary}</p>
              ) : null}
              {hasSignals ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {ambiguous ? (
                    <Badge variant="warning">{t("shared.classificationAmbiguous")}</Badge>
                  ) : null}
                  {unresolved ? (
                    <Badge variant="danger">{t("shared.correspondentUnresolved")}</Badge>
                  ) : null}
                  {routedType ? <Badge variant="brand">{routedType}</Badge> : null}
                  {warnings.map((warning) => (
                    <Badge key={warning} variant="outline">
                      {formatSignal(warning)}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {amount ? <span className="num text-sm font-medium">{amount}</span> : null}
              <ArrowRight className="size-4 text-muted-foreground opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100 group-focus-visible:opacity-100" />
            </div>
          </>
        );

        return (
          <Link
            key={document.id}
            to="/documents/$documentId"
            params={{ documentId: document.id }}
            className={rowClassName}
          >
            {content}
          </Link>
        );
      })}
    </div>
  );
}

export function LoadingBlock({ label }: { label: string }) {
  return (
    <div className="flex min-h-56 flex-col items-center justify-center gap-3 text-muted-foreground">
      <Spinner className="size-6 text-brand" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function ErrorBlock({
  label,
  action,
}: {
  label: string;
  action?: ReactNode;
}) {
  return (
    <Alert
      variant="destructive"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-danger/25 bg-danger-soft px-4 py-3.5 text-danger"
    >
      <AlertCircle className="size-5 shrink-0 translate-y-0" />
      <AlertDescription className="min-w-48 flex-1 text-danger">{label}</AlertDescription>
      {action ? <div className="shrink-0 text-foreground">{action}</div> : null}
    </Alert>
  );
}
