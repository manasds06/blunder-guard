"""Gradient-boosted decision trees for yes/no labels, in NumPy.

Same idea as LightGBM, minus the speed tricks: put every feature into 64 bins,
grow small trees level by level, and let each tree fix what the earlier ones
got wrong (Newton step on log loss). Small enough to read, and its trees are
plain arrays, so the browser can run them without a library.
"""

from __future__ import annotations

import numpy as np

BINS = 64


def sigmoid(z):
    return 1 / (1 + np.exp(-z))


def logloss(y, z) -> float:
    return float(np.mean(np.logaddexp(0, z) - y * z))


class Boost:
    def __init__(self, depth=5, lr=0.1, min_hess=20.0, l2=5.0) -> None:
        self.depth, self.lr, self.min_hess, self.l2 = depth, lr, min_hess, l2
        self.edges: list[np.ndarray] = []
        self.base = 0.0
        self.trees: list[tuple[np.ndarray, np.ndarray, np.ndarray]] = []  # feature, bin, leaf value

    def binned(self, x: np.ndarray) -> np.ndarray:
        # value <= edges[b] exactly when bin <= b
        return np.stack([np.searchsorted(e, x[:, j], side="left") for j, e in enumerate(self.edges)], 1).astype(np.uint8)

    def _tree(self, b: np.ndarray, g: np.ndarray, h: np.ndarray):
        n, f = b.shape
        inner = 2**self.depth - 1
        feat, cut = np.zeros(inner, np.int16), np.full(inner, BINS, np.int16)  # cut=BINS sends everything left
        node = np.zeros(n, np.int64)
        for level in range(self.depth):
            k, first = 2**level, 2**level - 1
            best = np.full(k, 1e-6)
            for j in range(f):
                key = node * BINS + b[:, j]
                gl = np.bincount(key, g, k * BINS).reshape(k, BINS).cumsum(1)
                hl = np.bincount(key, h, k * BINS).reshape(k, BINS).cumsum(1)
                gt, ht = gl[:, -1:], hl[:, -1:]
                gr, hr = gt - gl, ht - hl
                gain = gl**2 / (hl + self.l2) + gr**2 / (hr + self.l2) - gt**2 / (ht + self.l2)
                gain[(hl < self.min_hess) | (hr < self.min_hess)] = 0
                c = gain.argmax(1)
                v = gain[np.arange(k), c]
                up = v > best
                best[up], feat[first : first + k][up], cut[first : first + k][up] = v[up], j, c[up]
            at = first + node
            node = node * 2 + (b[np.arange(n), feat[at]] > cut[at])
        leaves = 2**self.depth
        value = -self.lr * np.bincount(node, g, leaves) / (np.bincount(node, h, leaves) + self.l2)
        return (feat, cut, value), value[node]

    def _apply(self, tree, b: np.ndarray) -> np.ndarray:
        feat, cut, value = tree
        node = np.zeros(len(b), np.int64)
        rows = np.arange(len(b))
        for level in range(self.depth):
            at = 2**level - 1 + node
            node = node * 2 + (b[rows, feat[at]] > cut[at])
        return value[node]

    def fit(self, x, y, xv, yv, rounds=400, patience=20) -> "Boost":
        self.edges = [np.unique(np.quantile(x[:, j], np.linspace(0, 1, BINS)[1:-1])) for j in range(x.shape[1])]
        b, bv = self.binned(x), self.binned(xv)
        self.base = float(np.log(y.mean() / (1 - y.mean())))
        z, zv = np.full(len(y), self.base), np.full(len(yv), self.base)
        best, best_at = logloss(yv, zv), 0
        for r in range(1, rounds + 1):
            p = sigmoid(z)
            tree, step = self._tree(b, p - y, p * (1 - p))
            self.trees.append(tree)
            z += step
            zv += self._apply(tree, bv)
            loss = logloss(yv, zv)
            if loss < best - 1e-6:
                best, best_at = loss, r
            elif r - best_at >= patience:
                break
        self.trees = self.trees[:best_at]
        return self

    def logit(self, x: np.ndarray) -> np.ndarray:
        b = self.binned(x)
        z = np.full(len(x), self.base)
        for t in self.trees:
            z += self._apply(t, b)
        return z
