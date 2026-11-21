import { Pie, PieChart } from "recharts";

type Props = {
  achievementRate: number;
};

export const MonthlyGoalChart = ({ achievementRate }: Props) => {
  const progress = Math.min(100, Math.max(0, achievementRate));

  const chartData = [
    { value: progress, fill: "var(--primary)" },
    { value: 100 - progress, fill: "var(--muted)" },
  ];

  return (
    <div className="relative size-40">
      <PieChart width={160} height={160}>
        <Pie
          data={chartData}
          dataKey="value"
          innerRadius={55}
          outerRadius={72}
          startAngle={90}
          endAngle={-270}
          stroke="none"
          isAnimationActive={false}
        />
      </PieChart>

      <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-2xl font-bold">
        {Math.floor(achievementRate)}%
      </p>
    </div>
  );
};