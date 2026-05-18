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

# =========================
# PS SPI0 EMIO -> ILI9341 LCD
# =========================
set_property PACKAGE_PIN V12 [get_ports SPI_0_0_sck_io]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_0_0_sck_io]

set_property PACKAGE_PIN U12 [get_ports SPI_0_0_io0_io]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_0_0_io0_io]

# SPI0 MISO is unused for LCD, assign it to the old uart_rxd spare pin for now
set_property PACKAGE_PIN U7 [get_ports SPI_0_0_io1_io]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_0_0_io1_io]

set_property PACKAGE_PIN T11 [get_ports SPI_0_0_ss_io]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_0_0_ss_io]



# =========================
# PS SPI1 EMIO -> XPT2046 Touch
# =========================
set_property PACKAGE_PIN Y14 [get_ports SPI_1_0_sck_io]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_1_0_sck_io]

set_property PACKAGE_PIN P14 [get_ports SPI_1_0_io0_io]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_1_0_io0_io]

set_property PACKAGE_PIN R14 [get_ports SPI_1_0_io1_io]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_1_0_io1_io]

set_property PACKAGE_PIN W14 [get_ports SPI_1_0_ss_io]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_1_0_ss_io]

# =========================
# PS GPIO EMIO -> LCD control and touch IRQ
# GPIO bit mapping:
# [0] lcd_dc
# [1] lcd_rst
# [2] lcd_led
# [3] t_irq
# [7:4] reserved
# =========================
set_property PACKAGE_PIN T12 [get_ports {GPIO_0_0_tri_io[0]}]
set_property IOSTANDARD LVCMOS33 [get_ports {GPIO_0_0_tri_io[0]}]

set_property PACKAGE_PIN T10 [get_ports {GPIO_0_0_tri_io[1]}]
set_property IOSTANDARD LVCMOS33 [get_ports {GPIO_0_0_tri_io[1]}]

set_property PACKAGE_PIN W13 [get_ports {GPIO_0_0_tri_io[2]}]
set_property IOSTANDARD LVCMOS33 [get_ports {GPIO_0_0_tri_io[2]}]

set_property PACKAGE_PIN T14 [get_ports {GPIO_0_0_tri_io[3]}]
set_property IOSTANDARD LVCMOS33 [get_ports {GPIO_0_0_tri_io[3]}]
set_property PULLUP true [get_ports {GPIO_0_0_tri_io[3]}]

# Park reserved GPIO bits on currently-unused/spare pins only if implementation demands constraints.
# If Vivado complains about unconstrained GPIO_0_0_tri_io[7:4], we will either reduce EMIO GPIO width or assign safe spare pins.
# QPSK digital baseband loopback pins on U8 expansion header
# TX_I: U8 pin55, RX_I: U8 pin57
# TX_Q: U8 pin56, RX_Q: U8 pin58
# Park unused SPI spare chip-select outputs on U8 expansion pins.
# Do not connect these pins during QPSK tests.

set_property PACKAGE_PIN R17 [get_ports SPI_0_0_ss1_o]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_0_0_ss1_o]

set_property PACKAGE_PIN R16 [get_ports SPI_0_0_ss2_o]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_0_0_ss2_o]

set_property PACKAGE_PIN V17 [get_ports SPI_1_0_ss1_o]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_1_0_ss1_o]

set_property PACKAGE_PIN V18 [get_ports SPI_1_0_ss2_o]
set_property IOSTANDARD LVCMOS33 [get_ports SPI_1_0_ss2_o]
