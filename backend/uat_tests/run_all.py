"""Runs the whole UAT suite and writes results.json. Usage: python run_all.py [module ...]"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import framework  # noqa: E402

MODULES = ["t_core", "t_pricing", "t_orders", "t_finance", "t_services", "t_enhancements", "t_workflow", "t_round3", "t_round4", "t_round5", "t_round6", "t_round7", "t_round8", "t_round9", "t_round10", "t_round11", "t_round12", "t_web_orders"]
chosen = sys.argv[1:] or MODULES
for name in chosen:
    print(f"\n=== {name} ===")
    __import__(name).run_all()
framework.save(os.path.join(os.path.dirname(__file__), "results.json"))
