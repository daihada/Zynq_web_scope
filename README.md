# Zynq Web Scope

Zynq-7020 based web oscilloscope and mixed-signal loopback demo.

The current design generates PWM waveforms in PL, filters and scales the signal externally, samples it through XADC VAUX2, transfers frames to DDR with AXI DMA ping-pong buffering, and streams the captured waveform to a browser over lwIP TCP.

## Current Features

- Vivado block design based on `system_wrapper`.
- PL PWM waveform output on `analog_pwm_out`.
- XADC VAUX2 input on `ad2_p/ad2_n`.
- Button control on `wave_btn`:
  - short press: switch frequency
  - long press over 2 seconds: switch waveform
- AXI DMA S2MM path:
  - `pwm_xadc_axis_source -> AXI DMA -> PS DDR`
  - DMA control base address: `0x40400000`
  - AXI GPIO control base address: `0x41200000`
- Vitis/lwIP TCP service on `192.168.1.10:6002`.
- PC web interface at `http://127.0.0.1:8081`.
- Browser display:
  - PWM target waveform
  - XADC actual waveform
  - frame count, elapsed time, min/max values, first captured words

## Hardware Pins

```tcl
set_property PACKAGE_PIN T20 [get_ports analog_pwm_out]
set_property IOSTANDARD LVCMOS33 [get_ports analog_pwm_out]
set_property DRIVE 8 [get_ports analog_pwm_out]
set_property SLEW SLOW [get_ports analog_pwm_out]

set_property PACKAGE_PIN K16 [get_ports wave_btn]
set_property IOSTANDARD LVCMOS33 [get_ports wave_btn]
set_property PULLUP true [get_ports wave_btn]

set_property PACKAGE_PIN M19 [get_ports ad2_p]
set_property IOSTANDARD LVCMOS33 [get_ports ad2_p]

set_property PACKAGE_PIN M20 [get_ports ad2_n]
set_property IOSTANDARD LVCMOS33 [get_ports ad2_n]
```

Use an external low-pass filter and divider between `analog_pwm_out` and XADC. Keep the XADC input within the board/XADC safe range.

## Data Format

Each captured sample is one 32-bit word:

```text
[31:16] = PWM target sample
[15:0]  = XADC actual sample
```

Each frame contains:

```text
1024 words = 4096 bytes
```

## TCP Protocol

Board IP:

```text
192.168.1.10
```

TCP port:

```text
6002
```

Commands:

```text
CAP1 -> capture and return one 4096-byte frame
STRM -> continuous ping-pong stream
STOP -> stop stream
```

## PC Web App

Run:

```powershell
cd G:\zynq\FPGA_project\Zynq_web_scope\pc_web_scope
npm start
```

Open:

```text
http://127.0.0.1:8081
```

The Node service bridges the browser to the Zynq TCP server.

## Main Files

- `FFT.xpr`: Vivado project.
- `FFT.srcs/sources_1/bd/system/system.bd`: block design.
- `FFT.srcs/sources_1/new/pwm_xadc_axis_source.v`: PWM generation, XADC sampling, AXI-Stream source.
- `vitis_eth/web_scope_tcp/src/echo.c`: lwIP TCP capture server with pipelined ping-pong streaming.
- `pc_web_scope/`: local browser UI and Node TCP bridge.

## Build Flow

1. Open `FFT.xpr` in Vivado.
2. Generate bitstream.
3. Export hardware with bitstream.
4. In Vitis, update hardware specification and rebuild the platform.
5. Build and run `web_scope_tcp`.
6. Start `pc_web_scope` on the PC.
