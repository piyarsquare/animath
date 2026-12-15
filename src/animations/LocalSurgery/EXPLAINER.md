## What am I looking at?

An ordinary flat three-dimensional courtyard containing **one localized topological surgery**: a stone pavilion in the center whose interior is not ordinary flat space, even though everything outside its walls is strictly flat Euclidean $\mathbb{R}^3$.

### Try it before opening the Diagnostic view

1. Stand in the South courtyard and look around: a terracotta **Clock Tower** (`WEST`, with `3` on the right and `9` on the left) sits to your left; a brass **Armillary Spire** (`EAST`) sits to your right; an inlaid **Compass Rose** lies at your feet.
2. Press **`M`** (or click **Drop marker**) to plant an asymmetric **`F` marker** right beside the South entrance.
3. Walk **around the outside** of the pavilion if you like — nothing changes. Outside the chamber, space is ordinary flat $\mathbb{R}^3$.
4. Now walk **through the South doorway** into the stone chamber. As you cross, watch the walls, floor, ceiling, and bronze ribs physically constrict around you down to the gilded waist ring, then open back out on the North side.
5. Step out into the North courtyard and look at the **`HELLO`** sign, the **Clock Tower**, and the **`WEST` / `EAST`** landmarks — then walk back *around the outside* of the pavilion to the marker you dropped earlier. It now reads backwards relative to you, and no turning of your head will put it right.
6. Walk through the chamber a **second** time to restore your original orientation.

### What is actually happening (the mathematics)

Rather than tiling a whole universe with an exotic global topology (as in *Solid Worlds*), here we start with flat $\mathbb{R}^3$, remove two disjoint open balls $B_A, B_B$ of radius $R_{\text{out}}$ (the South and North mouths of the pavilion), and connect their boundary spheres with a smooth finite-length throat $S^2 \times [-L, L]$ carrying the warped metric:

$$ds^2 = d\ell^2 + r(\ell)^2\,d\Omega^2$$

The radial profile $r(\ell)$ is an even degree-6 polynomial joining flat space $C^2$-smoothly at $\ell = \pm L$ ($r(\pm L) = R_{\text{out}}$, $r'(\pm L) = \pm 1$, $r''(\pm L) = 0$) while narrowing smoothly to an adjustable minimum waist $r(0) = r_{\min}$ inside. Because curvature vanishes identically outside $r = R_{\text{out}}$, local measurements anywhere in the courtyard remain strictly Euclidean.

Across the throat, the boundary spheres glue via $G = \operatorname{diag}(-1, +1, -1)$ ($\det G = +1$). Because moving from Mouth A to Mouth B also flips the radial normal from inward to outward, the full 3D chart transition has determinant $-\det G = -1$: this forms the non-orientable handle $\mathbb{R}^3 \# (S^2 \tilde{\times} S^1)$, the 3D analog of replacing two disks on a plane with a Klein handle. Switching **Gluing** to *Orientable* changes $G$ to $\operatorname{diag}(+1, +1, -1)$ ($\det = +1$), letting you compare the exact same felt constriction without orientation reversal.

Both your movement (with Levi-Civita parallel transport of your reference frame) and every pixel's light ray integrate the **same geodesic equation** of $ds^2$ — there are no glowing portals, teleport triggers, or scripted camera flips.

### Reading the naked sphere's lensing

In **Naked sphere** mode, two $1.50\text{ m}$-radius mouths float cleanly above inlaid bronze rings on the courtyard paving. Light rays entering a mouth conserve angular momentum $b = R_{\text{out}} \sin\alpha$, splitting the sphere's face cleanly at the **photon sphere** $b = r_{\min}$:

- **Inside the critical circle ($b < r_{\min}$):** rays clear the narrow waist and emerge from the far mouth — showing the mirror-reversed other side of the courtyard.
- **Outside the critical circle ($b > r_{\min}$):** rays cannot fit through the waist; they bend around the throat and boomerang back out the *same* mouth, forming Einstein rings of your own side.

Use the **Window / Lens / Pinch** presets (or the **Waist opening $r_{\min}/R$** slider) to sweep from an 86% clear mirror-window down to deep multi-ring lensing, toggle **Photon sphere ring ($b = r_{\min}$)** to highlight the exact gold boundary circle directly on the sphere, and open **Layout → Diagnostic** to watch live bent light rays (teal = through, amber = boomerang) alongside the top-down map, throat profile $r(\ell)$, trail, and frame determinant. Switch **Portal form** to **Stone room** for the enclosed vaulted chamber experience.

### Possible sources & where to go further

- **Morris & Thorne (1988), *"Wormholes in spacetime and their use for interstellar travel"*** and **Ellis (1973), *"Ether flow through a drainhole"*** — the classic spherically symmetric wormhole throat metric $ds^2 = d\ell^2 + r(\ell)^2 d\Omega^2$ adapted here to compactly supported $C^2$ surgery in flat $\mathbb{R}^3$.
- **Müller (2004), *"Visual appearance of a Morris–Thorne wormhole"*** and **James, von Tunzelmann, Franklin & Thorne (2015), *"Visualizing Interstellar's Wormhole"*** — geodesic ray-tracing through curved throats and the optical phenomenology of traversing a constricting waist.
- **Jeff Weeks, *The Shape of Space*** — orientability, connected sums ($M \# N$), and intrinsic first-person tests for orientation-reversing loops in 3-manifolds.
- **Matt Visser, *Lorentzian Wormholes*** — cut-and-paste surgical wormholes vs. smooth finite-throat metrics and non-orientable handles ("Alice handles" / Klein handles).
