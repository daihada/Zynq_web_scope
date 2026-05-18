# 
# Usage: To re-create this platform project launch xsct with below options.
# xsct G:\zynq\FPGA_project\QPSK_lvgl\vitis_eth\qpsk_lvgl_platform\platform.tcl
# 
# OR launch xsct and run below command.
# source G:\zynq\FPGA_project\QPSK_lvgl\vitis_eth\qpsk_lvgl_platform\platform.tcl
# 
# To create the platform in a different location, modify the -out option of "platform create" command.
# -out option specifies the output directory of the platform project.

platform create -name {qpsk_lvgl_platform}\
-hw {G:\zynq\FPGA_project\QPSK_lvgl\vitis\system_wrapper.xsa}\
-proc {ps7_cortexa9_0} -os {standalone} -out {G:/zynq/FPGA_project/QPSK_lvgl/vitis_eth}

platform write
platform generate -domains 
platform active {qpsk_lvgl_platform}
bsp reload
bsp setlib -name lwip211 -ver 1.8
bsp write
bsp reload
catch {bsp regenerate}
platform generate
platform active {qpsk_lvgl_platform}
platform config -updatehw {G:/zynq/FPGA_project/Zynq_web_scope/vitis_eth/system_wrapper.xsa}
platform generate
platform config -updatehw {G:/zynq/FPGA_project/Zynq_web_scope/vitis_eth/system_wrapper.xsa}
platform generate -domains 
platform config -updatehw {G:/zynq/FPGA_project/Zynq_web_scope/vitis_eth/system_wrapper.xsa}
platform generate -domains 
platform active {qpsk_lvgl_platform}
platform config -updatehw {G:/zynq/FPGA_project/Zynq_web_scope/vitis_eth/system_wrapper.xsa}
platform generate -domains 
platform config -updatehw {G:/zynq/FPGA_project/Zynq_web_scope/vitis_eth/system_wrapper.xsa}
platform generate -domains 
