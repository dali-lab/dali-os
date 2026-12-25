import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from "recharts";
import { HIRING_STATUS } from "~/hiring/lib/portal-cycle-card";

const DARKER = "var(--color-foreground)";
const LIGHTER = "var(--color-card)";

/** Stages that share a status dot, told apart by shade. */
const SHADE: Record<string, string> = {
  InvitedToInterview: LIGHTER,
  PostInterviewPending: DARKER,
  Waitlisted: LIGHTER,
  AcceptedElsewhere: DARKER,
  Withdrawn: LIGHTER,
};

export function stageColor(stage: string): string {
  const dot = stage === "InProgress" ? "active" : (HIRING_STATUS[stage]?.dot ?? "unset");
  const base = `var(--color-os-dot-${dot})`;
  return SHADE[stage] ? `color-mix(in srgb, ${base} 55%, ${SHADE[stage]})` : base;
}

export interface StatusSlice {
  status: string;
  label: string;
  count: number;
}

interface Props {
  data: StatusSlice[];
  selectedStatus: string | null;
  /** Clicking the selected slice again passes null (clears the filter). */
  onSelect: (status: string | null) => void;
}

function renderSliceLabel(props: any) {
  const { x, y, label, count, textAnchor } = props;
  return (
    <text
      x={x}
      y={y}
      textAnchor={textAnchor}
      dominantBaseline="central"
      fontSize={12}
      fill="var(--color-foreground)"
    >
      {`${label}: ${count}`}
    </text>
  );
}

export function StatusPie({ data, selectedStatus, onSelect }: Props) {
  const filtered = data.filter((d) => d.count > 0);
  const total = filtered.reduce((sum, d) => sum + d.count, 0);

  if (total === 0) {
    return (
      <div className="flex items-center justify-center h-72 text-muted-foreground">
        No applications match the current filter.
      </div>
    );
  }

  function handleClick(slice: StatusSlice) {
    onSelect(selectedStatus === slice.status ? null : slice.status);
  }

  return (
    <div className="w-full h-72 sm:h-80 overflow-hidden">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={filtered}
            dataKey="count"
            nameKey="label"
            cx="50%"
            cy="50%"
            outerRadius="60%"
            label={renderSliceLabel}
            labelLine={{ stroke: "var(--color-muted-foreground)" }}
            onClick={(_, idx) => handleClick(filtered[idx])}
            isAnimationActive={false}
          >
            {filtered.map((slice) => {
              const isSelected = selectedStatus === slice.status;
              const isDimmed = selectedStatus !== null && !isSelected;
              return (
                <Cell
                  key={slice.status}
                  fill={stageColor(slice.status)}
                  stroke={isSelected ? "var(--color-foreground)" : "var(--color-card)"}
                  strokeWidth={isSelected ? 3 : 1}
                  opacity={isDimmed ? 0.35 : 1}
                  style={{ cursor: "pointer" }}
                />
              );
            })}
          </Pie>
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--color-card)",
              border: "1px solid var(--color-border)",
              borderRadius: 6,
              color: "var(--color-foreground)",
            }}
            labelStyle={{ color: "var(--color-foreground)" }}
            itemStyle={{ color: "var(--color-foreground)" }}
            formatter={((value: any, _name: any, props: any) => [
              `${value} (${(((value as number) / total) * 100).toFixed(0)}%)`,
              props.payload.label,
            ]) as any}
          />
          <Legend
            iconSize={10}
            formatter={(label) => <span className="text-foreground">{label}</span>}
            wrapperStyle={{ fontSize: 12, cursor: "pointer" }}
            onClick={(entry: any) => {
              const slice = filtered.find((s) => s.label === entry.value);
              if (slice) handleClick(slice);
            }}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
