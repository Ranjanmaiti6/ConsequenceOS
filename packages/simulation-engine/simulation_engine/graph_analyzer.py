"""Graph analysis utilities built on NetworkX for ecosystem dependency intelligence."""

from __future__ import annotations

from typing import Iterable
import networkx as nx

from .models import DependencyEdge, EcosystemSnapshot, SystemEntity


class EcosystemGraphAnalyzer:
    """Directed dependency graph analyzer.

    Convention: edge A -> B means system B depends on system A,
    so consequences propagate along outgoing edges from A to B.
    """

    def __init__(self, snapshot: EcosystemSnapshot, include_unconfirmed: bool = False) -> None:
        self.snapshot = snapshot
        self.systems_by_id: dict[str, SystemEntity] = {
            s.id: s for s in snapshot.systems if include_unconfirmed or s.confirmed
        }
        self.edges: list[DependencyEdge] = [
            e
            for e in snapshot.dependencies
            if (include_unconfirmed or e.confirmed)
            and e.source_system_id in self.systems_by_id
            and e.target_system_id in self.systems_by_id
        ]
        self.edges_by_id: dict[str, DependencyEdge] = {e.id: e for e in self.edges}
        self.graph = nx.DiGraph()
        for sys_id, sys_obj in self.systems_by_id.items():
            self.graph.add_node(sys_id, name=sys_obj.name, category=sys_obj.category.value)
        for edge in self.edges:
            # Support multiple semantic edges between same pair by preserving first or merging;
            # engine iterates self.outgoing_edges[node] directly so no edge is lost.
            self.graph.add_edge(edge.source_system_id, edge.target_system_id, edge_id=edge.id)

        self.outgoing_edges: dict[str, list[DependencyEdge]] = {sid: [] for sid in self.systems_by_id}
        self.incoming_edges: dict[str, list[DependencyEdge]] = {sid: [] for sid in self.systems_by_id}
        for edge in self.edges:
            self.outgoing_edges[edge.source_system_id].append(edge)
            self.incoming_edges[edge.target_system_id].append(edge)

    def strongly_connected_components(self) -> list[list[str]]:
        """Return cyclic SCCs (size > 1 or self-loops)."""
        sccs: list[list[str]] = []
        for comp in nx.strongly_connected_components(self.graph):
            comp_list = sorted(comp)
            if len(comp_list) > 1 or (
                len(comp_list) == 1 and self.graph.has_edge(comp_list[0], comp_list[0])
            ):
                sccs.append(comp_list)
        return sccs

    def topological_order_condensation(self) -> list[list[str]]:
        """Compute topological ordering of strongly connected components."""
        cond = nx.condensation(self.graph)
        ordered: list[list[str]] = []
        for scc_node in nx.topological_sort(cond):
            members = sorted(cond.nodes[scc_node]["members"])
            ordered.append(members)
        return ordered

    def direct_dependents(self, system_id: str) -> list[str]:
        """Return system IDs that directly depend on system_id."""
        if system_id not in self.graph:
            return []
        return sorted(set(self.graph.successors(system_id)))

    def reachable_dependents_bfs(self, source_ids: Iterable[str]) -> dict[str, int]:
        """BFS hop distances from source_ids along propagation direction."""
        distances: dict[str, int] = {}
        queue: list[tuple[str, int]] = []
        for sid in source_ids:
            if sid in self.systems_by_id:
                distances[sid] = 0
                queue.append((sid, 0))
        idx = 0
        while idx < len(queue):
            curr, dist = queue[idx]
            idx += 1
            for nxt in self.direct_dependents(curr):
                if nxt not in distances:
                    distances[nxt] = dist + 1
                    queue.append((nxt, dist + 1))
        return distances

    def find_dependency_paths(
        self,
        source_ids: Iterable[str],
        target_id: str,
        cutoff: int = 8,
        max_paths: int = 5,
    ) -> list[list[str]]:
        """Reconstruct explainable simple directed paths from any source to target."""
        if target_id not in self.graph:
            return []
        paths: list[list[str]] = []
        for src in source_ids:
            if src not in self.graph or src == target_id:
                continue
            try:
                for path in nx.all_simple_paths(self.graph, source=src, target=target_id, cutoff=cutoff):
                    paths.append(list(path))
                    if len(paths) >= max_paths:
                        return paths
            except nx.NetworkXNoPath:
                continue
        return paths
