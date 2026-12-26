import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from "recharts";
import { useIsMobile } from "~/hooks/useIsMobile";
import { pipelineStageMeaning } from "~/hiring/lib/pipeline-stage";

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
  const base = `var(--color-os-dot-${pipelineStageMeaning(stage)})`;
  return SHADE[stage] ? `color-mix(in srgb, ${base} 55%, ${SHADE[stage]})` : base;
}

export interface StatusSlice {
  status: string;
  label: string;
  count: number;
}

/** On a phone the labels round the chart don't fit, so its legend carries the counts. */
export function legendWithCount(label: string, data: StatusSlice[]): string {
  return `${label}: ${data.find((d) => d.label === label)?.count ?? 0}`;
}

interface Props {
  data: StatusSlice[];
  selected: readonly string[];
  onPick: (status: string) => void;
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

export function StatusPie({ data, selected, onPick }: Props) {
  const filtered = data.filter((d) => d.count > 0);
  const phone = useIsMobile();
  const total = filtered.reduce((sum, d) => sum + d.count, 0);

  if (total === 0) return null;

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
            outerRadius={phone ? "85%" : "60%"}
            label={phone ? false : renderSliceLabel}
            labelLine={phone ? false : { stroke: "var(--color-muted-foreground)" }}
            onClick={(_, idx) => onPick(filtered[idx].status)}
            isAnimationActive={false}
          >
            {filtered.map((slice) => {
              const isSelected = selected.includes(slice.status);
              const isDimmed = selected.length > 0 && !isSelected;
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
            iconType="circle"
            iconSize={8}
            formatter={(label) => (
              <span className="text-foreground">{phone ? legendWithCount(label, filtered) : label}</span>
            )}
            wrapperStyle={{ fontSize: 12, cursor: "pointer" }}
            onClick={(entry: any) => {
              const slice = filtered.find((s) => s.label === entry.value);
              if (slice) onPick(slice.status);
            }}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
