"""Esquema Pydantic v2 para personajes bípedos 3D con anatomía propia, accesorios nítidos y paletas curadas."""
from __future__ import annotations

import re
from typing import Annotated, Literal, Union

from pydantic import BaseModel, Field, field_validator

Vec2 = tuple[float, float]
Vec3 = tuple[float, float, float]
HEX_RE = re.compile(r'^#[0-9A-Fa-f]{6}$')


class EllipsoidSpec(BaseModel):
    loc: Vec3
    r: Vec3
    rot_deg: Vec3 = (0.0, 0.0, 0.0)
    segs: int = Field(default=28, ge=8, le=64)
    mirror_x: bool = False
    region: str = 'body'

    @field_validator('r')
    @classmethod
    def positive_radii(cls, v: Vec3) -> Vec3:
        if any(x <= 0 for x in v):
            raise ValueError('radios deben ser > 0')
        return v


class TorsoSpec(BaseModel):
    zc: float = 0.365
    rz: float = 0.215
    rx: float = 0.184
    rx_slope: float = -0.022
    px: float = 2.5
    yc: float = -0.012
    yc_slope: float = -0.012
    ry: float = 0.158
    ry_slope: float = -0.012
    py: float = 2.35


class EarSpec(BaseModel):
    kind: Literal['cone', 'round', 'long', 'floppy', 'leaf', 'none'] = 'cone'
    x: float = 0.172
    y: float = -0.040
    z: float = 0.895
    base: float = 0.095
    height: float = 0.130
    depth: float = 0.070
    tilt: float = 12.0
    pitch: float = -6.0
    extra_horns: bool = False
    horn_x: float = 0.062
    horn_y: float = -0.030
    horn_z: float = 0.905
    horn_h: float = 0.090
    horn_r: float = 0.022


class TailSpec(BaseModel):
    kind: Literal['curve', 'stub', 'curly', 'none'] = 'curve'
    points: list[Vec2] = Field(default_factory=list)
    radius: float = 0.040
    tip_scale: float = 1.15
    loc: Vec3 = (0.0, 0.165, 0.220)
    r: Vec3 = (0.055, 0.065, 0.055)


# ---- Piezas nítidas (sin voxel-remesh) o extras orgánicos ----

class SharpEllipsoid(BaseModel):
    kind: Literal['ellipsoid'] = 'ellipsoid'
    name: str
    loc: Vec3
    r: Vec3
    rot_deg: Vec3 = (0.0, 0.0, 0.0)
    segs: int = 20
    mirror_x: bool = False
    region: str


class SharpCylinder(BaseModel):
    kind: Literal['cylinder'] = 'cylinder'
    name: str
    loc: Vec3
    r1: float
    r2: float
    depth: float
    rot_deg: Vec3 = (0.0, 0.0, 0.0)
    scale: Vec3 = (1.0, 1.0, 1.0)
    verts: int = 24
    mirror_x: bool = False
    region: str


class SharpTorusBelt(BaseModel):
    """Cinturón ajustado a un torso elíptico a altura z."""

    kind: Literal['belt'] = 'belt'
    name: str
    z: float
    yc: float = 0.0
    rx: float
    ry: float
    height: float = 0.042
    thickness: float = 0.018
    verts: int = 32
    region: str = 'belt'


class SharpBox(BaseModel):
    kind: Literal['box'] = 'box'
    name: str
    loc: Vec3
    size: Vec3
    rot_deg: Vec3 = (0.0, 0.0, 0.0)
    bevel: float = 0.006
    mirror_x: bool = False
    region: str


class SharpStar(BaseModel):
    kind: Literal['star'] = 'star'
    name: str
    loc: Vec3
    outer_r: float = 0.036
    inner_r: float = 0.016
    depth: float = 0.018
    rot_deg: Vec3 = (0.0, 0.0, 0.0)
    region: str = 'gold'


class SharpShield(BaseModel):
    kind: Literal['shield'] = 'shield'
    name: str
    loc: Vec3
    w: float = 0.052
    h: float = 0.064
    depth: float = 0.020
    rot_deg: Vec3 = (0.0, 0.0, 0.0)
    region: str = 'gold'


class SharpPoliceCap(BaseModel):
    """Gorra de policía estilizada: copa acampanada, banda oscura, visera curva, placa dorada y botones."""

    kind: Literal['police_cap'] = 'police_cap'
    name: str = 'police_cap'
    z_base: float = 0.785
    y_center: float = 0.015
    pitch_deg: float = -12.0
    band_rx: float = 0.192
    band_ry: float = 0.185
    band_h: float = 0.038
    crown_rx: float = 0.222
    crown_ry: float = 0.210
    crown_h: float = 0.120
    visor_len: float = 0.100
    visor_w: float = 0.182
    crown_region: str = 'cap_crown'
    band_region: str = 'cap_band'
    visor_region: str = 'cap_visor'
    badge_region: str = 'gold'


class SharpWebbedFoot(BaseModel):
    kind: Literal['webbed_foot'] = 'webbed_foot'
    name: str = 'webbed_foot'
    x: float = 0.095
    y: float = -0.025
    z: float = 0.026
    length: float = 0.115
    width: float = 0.088
    height: float = 0.030
    yaw_deg: float = 12.0
    region: str = 'feet'


SharpPart = Annotated[
    Union[
        SharpEllipsoid,
        SharpCylinder,
        SharpTorusBelt,
        SharpBox,
        SharpStar,
        SharpShield,
        SharpPoliceCap,
        SharpWebbedFoot,
    ],
    Field(discriminator='kind'),
]


class FlipperSpec(BaseModel):
    """Aleta plana estilo pingüino/pato en lugar de brazo cilíndrico de gato."""

    shoulder: Vec3
    tip: Vec3
    width: float = 0.058
    thickness: float = 0.034
    tip_r: float = 0.022


class RegionRule(BaseModel):
    """Regla 3D para colorear con precisión una parte del cuerpo (orejas, patitas, cola, franjas, etc.)."""

    kind: Literal['ellipsoid', 'z_below', 'z_above', 'z_band', 'y_above', 'x_abs_above', 'sphere_mirror']
    color_key: str
    loc: Vec3 = (0.0, 0.0, 0.0)
    r: Vec3 = (0.05, 0.05, 0.05)
    z: float = 0.0
    y: float = 0.0
    x: float = 0.0
    z_min: float = -10.0
    z_max: float = 10.0
    y_min: float = -10.0
    y_max: float = 10.0
    only_front: bool = False


class PaintSpec(BaseModel):
    palette: dict[str, str]
    base_key: str
    bottom_key: str
    region_colors: dict[str, str] = Field(default_factory=dict)
    # Zona de proyección de la cara (únicamente vista frontal)
    front_face_z: Vec2 = (0.56, 0.88)
    front_face_max_x: float = 0.24
    front_face_max_y: float = 0.02
    front_face_keys: list[str] = Field(default_factory=list)
    # Zona de proyección de la panza (únicamente vista frontal)
    front_belly_z: Vec2 = (0.14, 0.55)
    front_belly_max_x: float = 0.165
    front_belly_max_y: float = 0.02
    front_belly_keys: list[str] = Field(default_factory=list)
    # Opcional: espalda / vista superior (solo para especies con manchas o rayas)
    use_back_projection: bool = False
    back_keys: list[str] = Field(default_factory=list)
    use_top_projection: bool = False
    top_keys: list[str] = Field(default_factory=list)
    fg_threshold: int = Field(default=240, ge=180, le=252)
    rules: list[RegionRule] = Field(default_factory=list)

    @field_validator('palette')
    @classmethod
    def check_palette_hex(cls, v: dict[str, str]) -> dict[str, str]:
        for k, h in v.items():
            if not HEX_RE.match(h):
                raise ValueError(f'color inválido para {k}: {h}')
        return v


class CharacterSpec(BaseModel):
    id: str = Field(pattern=r'^[a-z][a-z0-9_]*$')
    display_name: str
    role: Literal['civilian', 'police'] = 'civilian'
    target_height: float = Field(default=1.0, gt=0.4, le=1.6)
    body_tris: int = Field(default=2000, ge=800, le=2600)
    voxel_size: float = Field(default=0.008, ge=0.005, le=0.02)

    # Bloques orgánicos que se funden con voxel remesh
    head: EllipsoidSpec
    cranium: EllipsoidSpec
    cheeks: EllipsoidSpec
    muzzle: EllipsoidSpec | None = None
    neck: EllipsoidSpec | None = None
    extra_organic: list[EllipsoidSpec] = Field(default_factory=list)
    torso: TorsoSpec = Field(default_factory=TorsoSpec)

    # Piernas orgánicas (opcionales: el pingüino usa cuerpo bajo + patas palmeadas nítidas)
    has_legs: bool = True
    leg_r: Vec2 = (0.058, 0.070)
    leg_x: float = 0.095
    leg_y: float = 0.010
    leg_top_z: float = 0.220
    foot_r: Vec3 = (0.055, 0.098, 0.040)

    # Brazos orgánicos O aletas
    arm_shoulder: Vec3 = (0.155, -0.010, 0.485)
    arm_hand: Vec3 = (0.278, -0.095, 0.325)
    arm_r: float = 0.048
    hand_r: Vec3 = (0.042, 0.052, 0.056)
    flipper: FlipperSpec | None = None

    ears: EarSpec = Field(default_factory=lambda: EarSpec(kind='none'))
    tail: TailSpec = Field(default_factory=lambda: TailSpec(kind='none'))

    # Piezas nítidas que NO se fusionan por remesh (gorra, pico, placa, estrella, cinturón, patas palmeadas)
    sharp_parts: list[SharpPart] = Field(default_factory=list)

    head_z: float = 0.56
    paint: PaintSpec
