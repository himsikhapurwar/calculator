import math
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import sympy as sp

app = FastAPI(title="Sympy Web Calculator")

# Add CORS Middleware to make local development and routing easier
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Model definitions
class CalcRequest(BaseModel):
    expression: str

class SolveRequest(BaseModel):
    equation: str
    variable: str = "x"

class PlotRequest(BaseModel):
    expression: str
    x_min: float = -10.0
    x_max: float = 10.0
    points: int = 200

# API endpoints
@app.post("/api/calculate")
def calculate(req: CalcRequest):
    expr_str = req.expression.strip()
    if not expr_str:
        raise HTTPException(status_code=400, detail="Empty expression")
    try:
        # Pre-process common visual symbols
        expr_str = expr_str.replace("×", "*").replace("÷", "/").replace("^", "**")
        
        # Parse using sympy
        expr = sp.sympify(expr_str)
        
        # Evaluate to float if numeric
        result = expr.evalf()
        
        # If it is a sympy number, convert to float/int
        if result.is_number:
            # Check for complex number
            if result.is_complex and not result.is_real:
                return {"status": "success", "result": str(result), "type": "complex"}
            
            val = float(result)
            # Check if it's an integer value
            if val.is_integer():
                return {"status": "success", "result": int(val), "type": "integer"}
            return {"status": "success", "result": val, "type": "float"}
        else:
            return {"status": "success", "result": str(expr), "type": "symbolic"}
    except Exception as e:
        return {"status": "error", "message": str(e)}

@app.post("/api/solve")
def solve_equation(req: SolveRequest):
    eq_str = req.equation.strip()
    if not eq_str:
        raise HTTPException(status_code=400, detail="Empty equation")
    try:
        # Pre-process
        eq_str = eq_str.replace("×", "*").replace("÷", "/").replace("^", "**")
        
        # Handle equations with '=' signs, converting LHS = RHS to LHS - RHS = 0
        if "=" in eq_str:
            lhs, rhs = eq_str.split("=", 1)
            eq_expr = sp.sympify(lhs) - sp.sympify(rhs)
        else:
            eq_expr = sp.sympify(eq_str)
        
        var = sp.Symbol(req.variable)
        solutions = sp.solve(eq_expr, var)
        
        # Format solutions
        formatted = []
        for sol in solutions:
            # Convert to float if it can be represented as float easily and isn't too huge
            if hasattr(sol, 'evalf'):
                eval_sol = sol.evalf()
                if eval_sol.is_number and (eval_sol.is_real or eval_sol.is_complex):
                    if eval_sol.is_real:
                        # Print float or int
                        val = float(eval_sol)
                        if val.is_integer():
                            formatted.append(f"{int(val)} (symbolic: {sol})")
                        else:
                            formatted.append(f"{val:.6g} (symbolic: {sol})")
                    else:
                        formatted.append(str(sol))
                else:
                    formatted.append(str(sol))
            else:
                formatted.append(str(sol))
            
        return {
            "status": "success", 
            "solutions": formatted, 
            "variable": req.variable,
            "equation_parsed": str(eq_expr) + " = 0"
        }
    except Exception as e:
        return {"status": "error", "message": str(e)}

@app.post("/api/plot")
def plot_equation(req: PlotRequest):
    expr_str = req.expression.strip()
    if not expr_str:
        raise HTTPException(status_code=400, detail="Empty expression")
    try:
        expr_str = expr_str.replace("×", "*").replace("÷", "/").replace("^", "**")
        expr = sp.sympify(expr_str)
        x = sp.Symbol('x')
        
        # Verify expression doesn't contain unexpected symbols
        free_symbols = expr.free_symbols
        unexpected = [s for s in free_symbols if s.name != 'x']
        if unexpected:
            raise ValueError(f"Expression should only contain 'x' as a variable. Found extra variables: {unexpected}")
            
        # Generate points
        points_data = []
        step = (req.x_max - req.x_min) / max(req.points - 1, 1)
        
        for i in range(req.points):
            x_val = req.x_min + i * step
            try:
                # Substitute and evaluate
                y_val_sp = expr.subs(x, x_val).evalf()
                
                # Verify it is a real number
                if y_val_sp.is_real:
                    y_val = float(y_val_sp)
                    if not math.isnan(y_val) and not math.isinf(y_val):
                        points_data.append({"x": x_val, "y": y_val})
            except Exception:
                # Skip points that cause errors (e.g. division by zero, complex log)
                continue
                
        return {"status": "success", "points": points_data}
    except Exception as e:
        return {"status": "error", "message": str(e)}

# Serve frontend static files
# We mount the directory first, then fallback to index.html for root path
app.mount("/static", StaticFiles(directory="app/static"), name="static")

@app.get("/")
def get_index():
    return FileResponse("app/static/index.html")
