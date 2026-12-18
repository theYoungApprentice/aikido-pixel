// Corrispondenza tra i 18 giunti del formato pose e le ossa del rig "game_engine" di MPFB.
// Il giunto e' la testa (head) dell'osso indicato.
export const JOINT_BONES = {
  pelvis: 'pelvis',
  spine: 'spine_03',
  neck: 'neck_01',
  head: 'head',
  lShoulder: 'upperarm_l', lElbow: 'lowerarm_l', lWrist: 'hand_l',
  rShoulder: 'upperarm_r', rElbow: 'lowerarm_r', rWrist: 'hand_r',
  lHip: 'thigh_l', lKnee: 'calf_l', lAnkle: 'foot_l', lToe: 'ball_l',
  rHip: 'thigh_r', rKnee: 'calf_r', rAnkle: 'foot_r', rToe: 'ball_r',
};

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
