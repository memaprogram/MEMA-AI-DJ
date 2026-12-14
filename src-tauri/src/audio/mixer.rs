//! Hardware-independent stereo mixer DSP.
//!
//! This module deliberately contains no sound-card or operating-system audio code.
//! The host audio callback can feed interleaved stereo samples into `process`.
//! `process` performs no heap allocation and keeps all filter/smoothing state in
//! the Mixer instance.

use std::f32::consts::PI;

const MIN_CUTOFF_HZ: f32 = 20.0;
const MAX_EQ_DB: f32 = 12.0;
const MIN_EQ_DB: f32 = -24.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct StereoFrame {
    pub left: f32,
    pub right: f32,
}

#[derive(Clone, Copy, Debug)]
struct Smoother {
    value: f32,
    target: f32,
    coefficient: f32,
}

impl Smoother {
    fn new(initial: f32, sample_rate: f32, smoothing_ms: f32) -> Self {
        let coefficient = smoothing_coefficient(sample_rate, smoothing_ms);
        Self { value: initial, target: initial, coefficient }
    }

    #[inline]
    fn set_target(&mut self, target: f32) {
        self.target = target;
    }

    #[inline]
    fn next(&mut self) -> f32 {
        self.value += (self.target - self.value) * self.coefficient;
        self.value
    }
}

#[inline]
fn smoothing_coefficient(sample_rate: f32, smoothing_ms: f32) -> f32 {
    if !sample_rate.is_finite() || sample_rate <= 0.0 {
        return 1.0;
    }
    let seconds = (smoothing_ms.max(0.1)) / 1000.0;
    1.0 - (-1.0 / (seconds * sample_rate)).exp()
}

#[derive(Clone, Copy, Debug, Default)]
struct OnePoleLowPass {
    state: f32,
}

impl OnePoleLowPass {
    #[inline]
    fn process(&mut self, input: f32, alpha: f32) -> f32 {
        self.state += alpha * (input - self.state);
        self.state
    }

    fn reset(&mut self) {
        self.state = 0.0;
    }
}

#[derive(Clone, Copy, Debug)]
struct ChannelEq {
    low_split: OnePoleLowPass,
    high_split: OnePoleLowPass,
}

impl Default for ChannelEq {
    fn default() -> Self {
        Self {
            low_split: OnePoleLowPass::default(),
            high_split: OnePoleLowPass::default(),
        }
    }
}

impl ChannelEq {
    #[inline]
    fn process(
        &mut self,
        input: f32,
        low_alpha: f32,
        high_alpha: f32,
        low_gain: f32,
        mid_gain: f32,
        high_gain: f32,
    ) -> f32 {
        // Complementary splits: low + (input - low) reconstructs input.
        // The middle band is the residual between the two crossover LPFs.
        let low_lp = self.low_split.process(input, low_alpha);
        let high_lp = self.high_split.process(input, high_alpha);
        let low = low_lp;
        let high = input - high_lp;
        let mid = input - low - high;
        low * low_gain + mid * mid_gain + high * high_gain
    }

    fn reset(&mut self) {
        self.low_split.reset();
        self.high_split.reset();
    }
}

#[derive(Clone, Copy, Debug)]
struct DeckDsp {
    left_eq: ChannelEq,
    right_eq: ChannelEq,
    volume: Smoother,
    low_gain: Smoother,
    mid_gain: Smoother,
    high_gain: Smoother,
}

impl DeckDsp {
    fn new(sample_rate: f32) -> Self {
        Self {
            left_eq: ChannelEq::default(),
            right_eq: ChannelEq::default(),
            volume: Smoother::new(1.0, sample_rate, 12.0),
            low_gain: Smoother::new(1.0, sample_rate, 15.0),
            mid_gain: Smoother::new(1.0, sample_rate, 15.0),
            high_gain: Smoother::new(1.0, sample_rate, 15.0),
        }
    }

    fn set_volume(&mut self, value: f32) {
        self.volume.set_target(value.clamp(0.0, 1.0));
    }

    fn set_eq_db(&mut self, low: f32, mid: f32, high: f32) {
        self.low_gain.set_target(db_to_gain(low));
        self.mid_gain.set_target(db_to_gain(mid));
        self.high_gain.set_target(db_to_gain(high));
    }

    #[inline]
    fn process(&mut self, frame: StereoFrame, low_alpha: f32, high_alpha: f32) -> StereoFrame {
        let low = self.low_gain.next();
        let mid = self.mid_gain.next();
        let high = self.high_gain.next();
        let volume = self.volume.next();
        StereoFrame {
            left: self.left_eq.process(frame.left, low_alpha, high_alpha, low, mid, high) * volume,
            right: self.right_eq.process(frame.right, low_alpha, high_alpha, low, mid, high) * volume,
        }
    }

    fn reset(&mut self) {
        self.left_eq.reset();
        self.right_eq.reset();
    }
}

#[inline]
fn db_to_gain(db: f32) -> f32 {
    10.0_f32.powf(db.clamp(MIN_EQ_DB, MAX_EQ_DB) / 20.0)
}

/// Convert a linear sample to a soft-limited value.
///
/// The curve is exactly linear up to 0.8, then smoothly approaches +/-1.0.
#[inline]
pub fn soft_limit(sample: f32) -> f32 {
    if !sample.is_finite() {
        return 0.0;
    }
    let magnitude = sample.abs();
    if magnitude <= 0.8 {
        sample
    } else {
        sample.signum() * (0.8 + 0.2 * ((magnitude - 0.8) / 0.2).tanh())
    }
}

/// Hardware-independent two-deck stereo mixer.
///
/// Inputs and output are interleaved stereo samples: `[L, R, L, R, ...]`.
/// Configure controls from the UI thread; call `process` from the audio thread.
/// The caller owns the buffers, so processing does not allocate.
#[derive(Clone, Debug)]
pub struct Mixer {
    sample_rate: f32,
    low_alpha: f32,
    high_alpha: f32,
    deck_a: DeckDsp,
    deck_b: DeckDsp,
    crossfader: Smoother,
    master: Smoother,
}

impl Mixer {
    pub fn new(sample_rate: f32) -> Self {
        let safe_rate = if sample_rate.is_finite() && sample_rate >= 8_000.0 {
            sample_rate
        } else {
            48_000.0
        };
        Self {
            sample_rate: safe_rate,
            low_alpha: cutoff_alpha(500.0, safe_rate),
            high_alpha: cutoff_alpha(2_500.0, safe_rate),
            deck_a: DeckDsp::new(safe_rate),
            deck_b: DeckDsp::new(safe_rate),
            crossfader: Smoother::new(0.0, safe_rate, 20.0),
            master: Smoother::new(1.0, safe_rate, 20.0),
        }
    }

    pub fn sample_rate(&self) -> f32 {
        self.sample_rate
    }

    /// Crossfader position: 0 = Deck A, 1 = center, 2 = Deck B.
    /// Values outside 0..=2 are clamped.
    pub fn set_crossfader(&mut self, position: f32) {
        self.crossfader.set_target(if position.is_finite() {
            position.clamp(0.0, 2.0)
        } else {
            1.0
        });
    }

    /// Master gain in the range 0..=1.
    pub fn set_master(&mut self, gain: f32) {
        self.master.set_target(if gain.is_finite() { gain.clamp(0.0, 1.0) } else { 0.0 });
    }

    pub fn set_deck_a_volume(&mut self, gain: f32) {
        self.deck_a.set_volume(gain);
    }

    pub fn set_deck_b_volume(&mut self, gain: f32) {
        self.deck_b.set_volume(gain);
    }

    /// Set low, mid and high EQ in dB. Unity (0 dB, 0 dB, 0 dB) is flat.
    pub fn set_deck_a_eq(&mut self, low_db: f32, mid_db: f32, high_db: f32) {
        self.deck_a.set_eq_db(low_db, mid_db, high_db);
    }

    pub fn set_deck_b_eq(&mut self, low_db: f32, mid_db: f32, high_db: f32) {
        self.deck_b.set_eq_db(low_db, mid_db, high_db);
    }

    /// Process the largest complete stereo region shared by both inputs and output.
    /// Returns the number of stereo frames written.
    pub fn process(&mut self, deck_a: &[f32], deck_b: &[f32], output: &mut [f32]) -> usize {
        let frames = (deck_a.len() / 2)
            .min(deck_b.len() / 2)
            .min(output.len() / 2);

        for frame_index in 0..frames {
            let i = frame_index * 2;
            let a = self.deck_a.process(
                StereoFrame { left: deck_a[i], right: deck_a[i + 1] },
                self.low_alpha,
                self.high_alpha,
            );
            let b = self.deck_b.process(
                StereoFrame { left: deck_b[i], right: deck_b[i + 1] },
                self.low_alpha,
                self.high_alpha,
            );

            let position = self.crossfader.next();
            let angle = position * (PI / 4.0);
            let gain_a = angle.cos();
            let gain_b = angle.sin();
            let master = self.master.next();

            output[i] = soft_limit((a.left * gain_a + b.left * gain_b) * master);
            output[i + 1] = soft_limit((a.right * gain_a + b.right * gain_b) * master);
        }

        frames
    }

    pub fn reset_filters(&mut self) {
        self.deck_a.reset();
        self.deck_b.reset();
    }
}

#[inline]
fn cutoff_alpha(cutoff_hz: f32, sample_rate: f32) -> f32 {
    let cutoff = cutoff_hz.clamp(MIN_CUTOFF_HZ, sample_rate * 0.45);
    1.0 - (-2.0 * PI * cutoff / sample_rate).exp()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run_constant(mixer: &mut Mixer, a: f32, b: f32, frames: usize) -> Vec<f32> {
        let input_a = vec![a; frames * 2];
        let input_b = vec![b; frames * 2];
        let mut output = vec![0.0; frames * 2];
        mixer.process(&input_a, &input_b, &mut output);
        output
    }

    #[test]
    fn unity_eq_reconstructs_signal() {
        let mut mixer = Mixer::new(48_000.0);
        let input: Vec<f32> = (0..4096).map(|i| ((i as f32) * 0.071).sin() * 0.5).collect();
        let silence = vec![0.0; input.len()];
        let mut out = vec![0.0; input.len()];
        mixer.process(&input, &silence, &mut out);
        let max_error = input.iter().zip(out.iter()).map(|(x,y)| (x-y).abs()).fold(0.0_f32, f32::max);
        assert!(max_error < 1e-5, "unity EQ error: {max_error}");
    }

    #[test]
    fn unity_eq_keeps_stereo_channels_separate() {
        let mut mixer = Mixer::new(48_000.0);
        let a = vec![0.25, -0.35; 512];
        let b = vec![0.0; a.len()];
        let mut out = vec![0.0; a.len()];
        mixer.process(&a, &b, &mut out);
        assert!((out[0] - 0.25).abs() < 1e-5);
        assert!((out[1] + 0.35).abs() < 1e-5);
    }

    #[test]
    fn low_band_cut_reduces_steady_low_frequency() {
        let mut mixer = Mixer::new(48_000.0);
        mixer.set_deck_a_eq(-24.0, 0.0, 0.0);
        let n = 12_000;
        let a: Vec<f32> = (0..n).flat_map(|i| {
            let x = (2.0 * PI * 80.0 * i as f32 / 48_000.0).sin() * 0.3;
            [x, x]
        }).collect();
        let mut out = vec![0.0; a.len()];
        mixer.process(&a, &vec![0.0; a.len()], &mut out);
        let rms_in = rms(&a[8000..]);
        let rms_out = rms(&out[8000..]);
        assert!(rms_out < rms_in * 0.20, "low cut ratio {}", rms_out / rms_in);
    }

    #[test]
    fn high_band_cut_reduces_steady_high_frequency() {
        let mut mixer = Mixer::new(48_000.0);
        mixer.set_deck_a_eq(0.0, 0.0, -24.0);
        let n = 12_000;
        let a: Vec<f32> = (0..n).flat_map(|i| {
            let x = (2.0 * PI * 8_000.0 * i as f32 / 48_000.0).sin() * 0.3;
            [x, x]
        }).collect();
        let mut out = vec![0.0; a.len()];
        mixer.process(&a, &vec![0.0; a.len()], &mut out);
        let rms_in = rms(&a[8000..]);
        let rms_out = rms(&out[8000..]);
        assert!(rms_out < rms_in * 0.35, "high cut ratio {}", rms_out / rms_in);
    }

    #[test]
    fn mid_band_cut_reduces_mid_frequency() {
        let mut mixer = Mixer::new(48_000.0);
        mixer.set_deck_a_eq(0.0, -24.0, 0.0);
        let n = 16_000;
        let a: Vec<f32> = (0..n).flat_map(|i| {
            let x = (2.0 * PI * 1_000.0 * i as f32 / 48_000.0).sin() * 0.3;
            [x, x]
        }).collect();
        let mut out = vec![0.0; a.len()];
        mixer.process(&a, &vec![0.0; a.len()], &mut out);
        let rms_in = rms(&a[12_000..]);
        let rms_out = rms(&out[12_000..]);
        assert!(rms_out < rms_in * 0.75, "mid cut ratio {}", rms_out / rms_in);
    }

    #[test]
    fn crossfader_left_is_deck_a() {
        let mut mixer = Mixer::new(48_000.0);
        mixer.set_crossfader(0.0);
        let out = run_constant(&mut mixer, 0.2, 0.0, 512);
        assert!((out[out.len()-2] - 0.2).abs() < 1e-4);
    }

    #[test]
    fn crossfader_right_is_deck_b() {
        let mut mixer = Mixer::new(48_000.0);
        mixer.set_crossfader(2.0);
        let out = run_constant(&mut mixer, 0.0, 0.2, 6_000);
        assert!((out[out.len()-2] - 0.2).abs() < 1e-4);
    }

    #[test]
    fn crossfader_center_uses_equal_power_law() {
        let mut mixer = Mixer::new(48_000.0);
        mixer.set_crossfader(1.0);
        let out = run_constant(&mut mixer, 0.2, 0.2, 6_000);
        let expected = 0.2 * 2.0_f32.sqrt();
        assert!((out[out.len()-2] - expected).abs() < 1e-4);
    }

    #[test]
    fn master_control_is_smoothed() {
        let mut mixer = Mixer::new(48_000.0);
        mixer.set_master(0.0);
        let out = run_constant(&mut mixer, 0.5, 0.0, 4);
        assert!(out[0] > out[6]);
        assert!(out[6] > 0.0);
    }

    #[test]
    fn soft_limiter_bounds_hot_signal() {
        for sample in [-100.0, -2.0, -1.0, 1.0, 2.0, 100.0] {
            let limited = soft_limit(sample);
            assert!(limited.abs() <= 1.0);
            assert_eq!(limited.is_finite(), true);
        }
    }

    #[test]
    fn invalid_sample_rate_falls_back_to_48khz() {
        let mixer = Mixer::new(f32::NAN);
        assert_eq!(mixer.sample_rate(), 48_000.0);
    }

    #[test]
    fn process_handles_short_and_odd_buffers_safely() {
        let mut mixer = Mixer::new(48_000.0);
        let a = [0.1, 0.1, 0.2];
        let b = [0.0, 0.0];
        let mut out = [9.0, 9.0, 9.0, 9.0];
        let frames = mixer.process(&a, &b, &mut out);
        assert_eq!(frames, 1);
        assert!((out[0] - 0.1).abs() < 1e-5);
        assert!((out[1] - 0.1).abs() < 1e-5);
        assert_eq!(out[2], 9.0);
    }

    fn rms(samples: &[f32]) -> f32 {
        (samples.iter().map(|x| x*x).sum::<f32>() / samples.len() as f32).sqrt()
    }
}
