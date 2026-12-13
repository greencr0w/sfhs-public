import { useEffect, useMemo, useRef, useState } from 'react';
import { Background, BackgroundVariant, Controls, Handle, Position, ReactFlow, ReactFlowProvider, getSmoothStepPath } from '@xyflow/react';
import type { Connection, Edge, EdgeProps, Node, NodeChangeset, NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import type { NodeType, Position as XY } from '../../engine';
import { Icon, NODE_ICON } from '../icons';
import { TYPE_LABEL } from '../labels';

/** What the map needs to draw one node. Built from the GM's or the player's data. */
export interface MapItem {
  id: string;
  type: NodeType;
  name: string;
  tier: number;
  parentId: string | null;
  /** Other routes in (converging routes): more parents drawn as extra traces. */
  extraParentIds?: string[];
  /** Secret routes (parent ids): drawn faint, like nodes hidden from players. */
  secretRouteIds?: string[];
  position: XY;
  dc?: number;
  /** Open in play, or "starts unlocked" in the editor. */
  open: boolean;
  /** GM views only: players can't see this node yet. */
  hiddenFromPlayers?: boolean;
  /** Player view: can be hacked now. */
  hackable?: boolean;
  /** Last event flash: success or failure. */
  flash?: 'success' | 'failure';
  /** Icon key; defaults to the type's icon. */
  icon?: string;
  /** Short status tags shown under the name (e.g. "HOSTILE 3/5", "ERASED"). */
  tags?: string[];
  /** Colour cue, always paired with a tag or line style. */
  tone?: 'danger' | 'warn' | 'dead' | 'countermeasure';
}

type FlowNode = Node<{ item: MapItem }, 'net'>;

function NetNodeView({ data, selected }: NodeProps<FlowNode>) {
  const { item } = data;
  const cls = [
    'net-node',
    `net-node--${item.type}`,
    item.open ? 'is-open' : 'is-locked',
    item.hiddenFromPlayers ? 'is-hidden' : '',
    item.hackable ? 'is-hackable' : '',
    item.flash ? `flash-${item.flash}` : '',
    item.tone ? `tone-${item.tone}` : '',
    selected ? 'is-selected' : '',
  ].join(' ');
  const led = item.tone === 'danger' ? 'led--danger' : item.hackable ? 'led--hot' : item.open ? 'led--on' : 'led--off';
  return (
    <div className={cls}>
      {item.type !== 'entry' && <Handle type="target" position={Position.Top} />}
      <div className="net-node__head">
        <span className={`led ${led}`} aria-hidden="true" />
        <span className="net-node__type">{TYPE_LABEL[item.type] ?? item.type}</span>
        <span className="net-node__tier">T{item.tier}</span>
      </div>
      <div className="net-node__body">
        <Icon name={item.icon ?? NODE_ICON[item.type]} className="net-node__icon" />
        <div className="net-node__name">{item.name}</div>
        {item.tags && item.tags.length > 0 && (
          <div className="net-node__tags">
            {item.tags.map((t) => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="net-node__meta">
        {item.dc !== undefined ? <span className="net-node__dc">DC {item.dc}</span> : <span className="net-node__dc">--</span>}
        <span className="spacer" />
        <Icon
          name={item.open ? 'state/unlocked' : 'state/locked'}
          title={item.open ? 'Unlocked' : 'Locked'}
          className="net-node__state"
        />
        {item.hiddenFromPlayers && <Icon name="state/hidden-from-players" title="Hidden from players" className="net-node__state" />}
      </div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

type TraceEdge = Edge<{ open: boolean; hidden: boolean; extra?: boolean }, 'trace'>;

/** A right-angled circuit trace: dim and gated while the child is locked, live data packets once it is open. */
function TraceEdgeView({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<TraceEdge>) {
  // A second route in bends just above its target, so it doesn't run along another node's row of children.
  const centerY = data?.extra && targetY - sourceY > 60 ? targetY - 26 : undefined;
  const [path] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, borderRadius: 0, offset: 18, centerY });
  const open = data?.open ?? false;
  return (
    <g className={`trace ${open ? 'trace--open' : 'trace--locked'}${data?.hidden ? ' trace--hidden' : ''}`}>
      <path className="trace__glow" d={path} />
      <path className="trace__line" d={path} />
      {open && <path className="trace__packets" d={path} />}
      <rect className="trace__pad" x={sourceX - 3} y={sourceY - 1} width={6} height={6} />
      <rect className="trace__pad" x={targetX - 3} y={targetY - 5} width={6} height={6} />
      {!open && (
        <g className="trace__gate" transform={`translate(${targetX} ${targetY - 16})`}>
          <rect x={-6} y={-6} width={12} height={12} />
          <path d="M-3 -3L3 3M3 -3L-3 3" />
        </g>
      )}
    </g>
  );
}

const edgeTypes = { trace: TraceEdgeView };

const nodeTypes = { net: NetNodeView };

export interface NetworkMapProps {
  items: MapItem[];
  selectedId: string | null;
  onSelect(id: string | null): void;
  editable?: boolean;
  onMove?(id: string, pos: XY): void;
  /** Editor: dragging from parent to child sets the child's parent (with Shift held: adds another route in). */
  onLink?(childId: string, parentId: string, addRoute: boolean): void;
  onDelete?(id: string): void;
  snap?: boolean;
}

function toFlow(items: MapItem[], selectedId: string | null, editable: boolean): FlowNode[] {
  return items.map((item) => ({
    id: item.id,
    type: 'net',
    position: { ...item.position },
    data: { item },
    selected: item.id === selectedId,
    draggable: editable,
    deletable: editable && item.type !== 'entry',
  }));
}

function MapInner({ items, selectedId, onSelect, editable = false, onMove, onLink, onDelete, snap }: NetworkMapProps) {
  const [nodes, setNodes] = useState<FlowNode[]>(() => toFlow(items, selectedId, editable));
  useEffect(() => {
    setNodes(toFlow(items, selectedId, editable));
  }, [items, selectedId, editable]);

  // Shift held while dragging a link adds a route instead of changing the parent.
  const shift = useRef(false);
  useEffect(() => {
    if (!editable) return;
    const on = (e: KeyboardEvent) => (shift.current = e.shiftKey);
    window.addEventListener('keydown', on);
    window.addEventListener('keyup', on);
    return () => {
      window.removeEventListener('keydown', on);
      window.removeEventListener('keyup', on);
    };
  }, [editable]);

  const edges: TraceEdge[] = useMemo(() => {
    const ids = new Set(items.map((i) => i.id));
    return items.flatMap((i) =>
      [i.parentId, ...(i.extraParentIds ?? [])]
        .filter((p, k, all): p is string => !!p && ids.has(p) && all.indexOf(p) === k)
        .map((p, k) => ({
          id: `${p}->${i.id}`,
          source: p,
          target: i.id,
          type: 'trace' as const,
          data: { open: i.open, hidden: !!i.hiddenFromPlayers || !!i.secretRouteIds?.includes(p), extra: k > 0 },
          selectable: false,
          deletable: false,
        })),
    );
  }, [items]);

  return (
    <ReactFlow<FlowNode, TraceEdge>
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={(changes: NodeChangeset<FlowNode>) => setNodes((ns) => changes.applyTo(ns))}
      onNodeClick={(_, n) => onSelect(n.id)}
      onPaneClick={() => onSelect(null)}
      onNodeDragStop={(_, n) => onMove?.(n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) })}
      onConnect={(c: Connection) => c.source && c.target && onLink?.(c.target, c.source, shift.current)}
      onNodesDelete={(ns) => ns.forEach((n) => onDelete?.(n.id))}
      nodesDraggable={editable}
      nodesConnectable={editable}
      deleteKeyCode={editable ? ['Delete', 'Backspace'] : null}
      snapToGrid={snap}
      snapGrid={[20, 20]}
      fitView
      fitViewOptions={{ padding: 0.3, maxZoom: 1.2 }}
      minZoom={0.2}
      proOptions={{ hideAttribution: false }}
    >
      <Background id="fine" variant={BackgroundVariant.Dots} gap={20} size={1.2} color="#0f4422" />
      <Background id="coarse" variant={BackgroundVariant.Lines} gap={100} lineWidth={1} color="#0a2a15" />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}

export function NetworkMap(props: NetworkMapProps) {
  return (
    <div className={`map${props.editable ? '' : ' map--readonly'}`}>
      <ReactFlowProvider>
        <MapInner {...props} />
      </ReactFlowProvider>
    </div>
  );
}
