import { Area, AreaChart, Cell, Legend, Pie, PieChart as RechartsPieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AdminChartPoint } from '../../../services/api/adminApi';
import { formatNumber, formatChartLabel } from './AdminUtils';

export function getTimeSubtitle(timeFilter: string, t: any) {
  if (timeFilter === '7days') return t('last7DaysLabel', { defaultValue: '7 ngày gần nhất' })
  if (timeFilter === '30days') return t('last30DaysLabel', { defaultValue: '30 ngày gần nhất' })
  return t('allTimeLabel', { defaultValue: '90 ngày gần nhất' })
}

export function TrendLineChart({
  data,
  isLoading,
  tone,
  t,
}: {
  data: AdminChartPoint[]
  isLoading: boolean
  tone: 'primary' | 'blue'
  t: any
}) {
  if (isLoading) {
    return <div className="admin-chart-placeholder">{t('chartLoading')}</div>
  }

  if (data.length === 0) {
    return <div className="admin-chart-placeholder">{t('chartNoData')}</div>
  }

  const color = tone === 'primary' ? '#14b8a6' : '#3b82f6'

  return (
    <div className="admin-trend-chart" style={{ height: '240px', width: '100%', marginTop: '24px' }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart accessibilityLayer={false} data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`color${tone}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={color} stopOpacity={0.3}/>
              <stop offset="95%" stopColor={color} stopOpacity={0}/>
            </linearGradient>
          </defs>
          <XAxis 
            dataKey="label" 
            axisLine={false} 
            tickLine={false} 
            interval="preserveStartEnd"
            minTickGap={24}
            tick={{ fill: 'var(--muted)', fontSize: 12 }} 
            dy={10}
          />
          <YAxis 
            axisLine={false} 
            tickLine={false} 
            width={36}
            tick={{ fill: 'var(--muted)', fontSize: 12 }}
          />
          <Tooltip 
            contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--line)', borderRadius: '12px', color: 'var(--text)', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}
            itemStyle={{ color: color, fontWeight: 'bold' }}
            cursor={{ stroke: 'var(--line)', strokeWidth: 1, strokeDasharray: '4 4' }}
          />
          <Area 
            type="monotone" 
            dataKey="value" 
            stroke={color} 
            strokeWidth={3}
            fillOpacity={1} 
            fill={`url(#color${tone})`} 
            activeDot={{ r: 6, strokeWidth: 0, fill: color }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

export function DistributionChart({
  data,
  isLoading,
  tone,
  t,
}: {
  data: AdminChartPoint[]
  isLoading: boolean
  tone: 'primary' | 'orange' | 'blue'
  t: any
}) {
  const total = data.reduce((sum, point) => sum + point.value, 0)

  if (isLoading) {
    return <div className="admin-chart-placeholder">{t('dataLoading')}</div>
  }

  if (total === 0) {
    return <div className="admin-chart-placeholder">{t('chartNoData')}</div>
  }

  const COLORS = tone === 'primary'
    ? ['#14b8a6', '#0d9488', '#06b6d4', '#34d399', '#5eead4']
    : tone === 'orange'
    ? ['#f59e0b', '#ea580c', '#fbbf24', '#fb923c', '#fde68a']
    : ['#3b82f6', '#2563eb', '#6366f1', '#60a5fa', '#93c5fd']

  const formattedData = data.map(d => ({ ...d, label: formatChartLabel(d.label, t) }))

  return (
    <div className="admin-distribution" style={{ height: '240px', width: '100%', marginTop: '12px' }}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsPieChart accessibilityLayer={false}>
          <Tooltip 
            contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--line)', borderRadius: '12px', color: 'var(--text)', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}
            itemStyle={{ color: 'var(--text)', fontWeight: 'bold' }}
            formatter={(value: any, name: any) => [formatNumber(Number(value)), String(name || t('countLabel'))]}
          />
          <Legend 
            wrapperStyle={{ fontSize: '12px', color: 'var(--muted)', paddingTop: '10px' }} 
            layout="horizontal" 
            verticalAlign="bottom" 
            align="center"
            iconType="circle"
            iconSize={8}
          />
          <Pie
            data={formattedData}
            cx="50%"
            cy="45%"
            innerRadius={52}
            outerRadius={76}
            paddingAngle={4}
            dataKey="value"
            nameKey="label"
            stroke="none"
          >
            {formattedData.map((_, index) => (
              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
            ))}
          </Pie>
        </RechartsPieChart>
      </ResponsiveContainer>
    </div>
  )
}
