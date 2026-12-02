"""Single-process CPU workload used by the live capture integration check."""

import sys

import torch


@torch.compile(backend="eager", dynamic=False)
def forward(x):
    return x + 1


for size in map(int, sys.argv[1:] or ["3", "4"]):
    result = forward(torch.ones(size))
    assert result.shape == (size,)
